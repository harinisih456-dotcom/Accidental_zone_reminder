"""Real road routing, geocoding, and black-spot corridor detection endpoints.

Uses OpenStreetMap Nominatim (geocoding) and OSRM (driving route & turn-by-turn steps)
and computes real geodesic distances from official accident black spots to the route polyline.
Never fabricates routes, coordinates, or hazard detections.
"""

import asyncio
import math
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np
from fastapi import APIRouter, HTTPException, Query, status

from api.database.supabase import get_supabase_client, is_supabase_configured
from api.services.data_service import InMemoryZoneStore

router = APIRouter(
    prefix="/api/routing",
    tags=["Route Navigation & Corridor Hazards"],
)

NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
OSRM_ROUTE_URLS = [
    ("OSRM (OpenStreetMap)", "https://router.project-osrm.org/route/v1/driving"),
    ("OpenStreetMap DE OSRM Mirror", "https://routing.openstreetmap.de/routed-car/route/v1/driving"),
]
HTTP_HEADERS = {
    "User-Agent": "AccidentalZoneReminder/2.0 (https://github.com/durgaprasaddasaradha/Accidental_zone_reminder)"
}


async def _get_with_retry(
    url: str,
    params: Dict[str, Any],
    timeout: float = 15.0,
    attempts: int = 2,
) -> httpx.Response:
    last_exc: Optional[Exception] = None
    async with httpx.AsyncClient(timeout=timeout, headers=HTTP_HEADERS) as client:
        for attempt in range(attempts):
            try:
                resp = await client.get(url, params=params)
                if resp.status_code == 200 or resp.status_code < 500:
                    return resp
                last_exc = RuntimeError(f"HTTP {resp.status_code}")
            except Exception as exc:
                last_exc = exc
            if attempt < attempts - 1:
                await asyncio.sleep(0.4 * (attempt + 1))
    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Request failed without response")


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_r = 6371000.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2.0) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lon / 2.0) ** 2
    )
    return earth_r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _point_to_segment_distance_meters(
    p_lat: float,
    p_lon: float,
    a_lat: float,
    a_lon: float,
    b_lat: float,
    b_lon: float,
) -> Tuple[float, float, float, float]:
    """Compute shortest distance (meters) from point P to segment AB on Earth's surface.

    Uses local equirectangular tangent-plane projection for segment parameter t in [0, 1],
    then exact Haversine distance to the projected closest point.
    Returns (distance_m, closest_lat, closest_lon, t).
    """
    ref_lat_rad = math.radians((a_lat + b_lat) * 0.5)
    cos_lat = max(1e-6, math.cos(ref_lat_rad))
    m_per_deg_lat = 111320.0
    m_per_deg_lon = 111320.0 * cos_lat

    ax = 0.0
    ay = 0.0
    bx = (b_lon - a_lon) * m_per_deg_lon
    by = (b_lat - a_lat) * m_per_deg_lat
    px = (p_lon - a_lon) * m_per_deg_lon
    py = (p_lat - a_lat) * m_per_deg_lat

    ab2 = bx * bx + by * by
    if ab2 <= 1e-9:
        return _haversine_meters(p_lat, p_lon, a_lat, a_lon), a_lat, a_lon, 0.0

    t = max(0.0, min(1.0, (px * bx + py * by) / ab2))
    c_lat = a_lat + t * (b_lat - a_lat)
    c_lon = a_lon + t * (b_lon - a_lon)
    dist = _haversine_meters(p_lat, p_lon, c_lat, c_lon)
    return dist, c_lat, c_lon, t


def _format_osrm_instruction(step: Dict[str, Any]) -> str:
    maneuver = step.get("maneuver") or {}
    m_type = str(maneuver.get("type") or "continue").replace("_", " ")
    modifier = str(maneuver.get("modifier") or "").replace("_", " ")
    street = str(step.get("name") or "").strip()

    if m_type == "depart":
        base = f"Head {modifier}".strip() if modifier else "Depart"
        return f"{base} on {street}" if street else base
    if m_type == "arrive":
        return f"Arrive at {street}" if street else "Arrive at destination"
    if m_type == "roundabout":
        exit_no = maneuver.get("exit")
        exit_txt = f"take exit {exit_no}" if exit_no else "enter roundabout"
        return f"At the roundabout, {exit_txt}" + (f" onto {street}" if street else "")
    if m_type == "turn":
        base = f"Turn {modifier}".strip() if modifier else "Turn"
        return f"{base} onto {street}" if street else base
    if m_type in {"new name", "continue"}:
        if modifier and modifier != "straight":
            base = f"Keep {modifier}"
        else:
            base = "Continue"
        return f"{base} onto {street}" if street else f"{base} straight"
    if m_type in {"merge", "on ramp", "off ramp", "fork", "end of road"}:
        label = m_type.title()
        if modifier:
            label = f"{label} ({modifier})"
        return f"{label} onto {street}" if street else label

    base = f"{m_type.title()} {modifier}".strip()
    return f"{base} onto {street}" if street else base


def _get_mapped_zones() -> List[Dict[str, Any]]:
    if is_supabase_configured():
        client = get_supabase_client()
        if client is not None:
            res = (
                client.table("accident_zones")
                .select("*")
                .eq("is_active", True)
                .not_.is_("latitude", "null")
                .not_.is_("longitude", "null")
                .execute()
            )
            return res.data or []

    return [
        z
        for z in InMemoryZoneStore.get_zones()
        if z.get("is_active", True)
        and z.get("latitude") is not None
        and z.get("longitude") is not None
    ]


@router.get("/geocode")
async def geocode_place(
    q: str = Query(..., min_length=2, description="Place, city, or highway name in India"),
    limit: int = Query(6, ge=1, le=10),
):
    try:
        resp = await _get_with_retry(
            NOMINATIM_SEARCH_URL,
            params={
                "q": q.strip(),
                "format": "jsonv2",
                "countrycodes": "in",
                "limit": limit,
                "addressdetails": 1,
            },
            timeout=12.0,
            attempts=2,
        )
        if resp.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Geocoding service returned HTTP {resp.status_code}.",
            )
        items = resp.json()
        results = [
            {
                "display_name": item.get("display_name"),
                "short_name": item.get("name") or str(item.get("display_name", "")).split(",")[0],
                "latitude": float(item["lat"]),
                "longitude": float(item["lon"]),
                "type": item.get("type"),
            }
            for item in items
            if item.get("lat") and item.get("lon")
        ]
        return {"query": q, "results": results}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Unable to reach OpenStreetMap Nominatim geocoding service: {exc}",
        ) from exc


@router.get("/reverse")
async def reverse_geocode(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
):
    try:
        resp = await _get_with_retry(
            NOMINATIM_REVERSE_URL,
            params={
                "lat": lat,
                "lon": lon,
                "format": "jsonv2",
            },
            timeout=12.0,
            attempts=2,
        )
        if resp.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Reverse geocoding returned HTTP {resp.status_code}.",
            )
        data = resp.json()
        return {
            "display_name": data.get("display_name") or f"{lat:.5f}, {lon:.5f}",
            "latitude": lat,
            "longitude": lon,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Unable to reach OpenStreetMap Nominatim reverse geocoder: {exc}",
        ) from exc


@router.get("/route")
async def compute_route_with_hazards(
    start_lat: float = Query(..., ge=-90.0, le=90.0),
    start_lon: float = Query(..., ge=-180.0, le=180.0),
    end_lat: float = Query(..., ge=-90.0, le=90.0),
    end_lon: float = Query(..., ge=-180.0, le=180.0),
    corridor_meters: float = Query(2000.0, ge=100.0, le=25000.0),
):
    route_params = {
        "overview": "full",
        "geometries": "geojson",
        "steps": "true",
    }
    resp: Optional[httpx.Response] = None
    used_provider = OSRM_ROUTE_URLS[0][0]
    failures: List[str] = []

    for provider_name, base_url in OSRM_ROUTE_URLS:
        url = f"{base_url}/{start_lon},{start_lat};{end_lon},{end_lat}"
        try:
            candidate = await _get_with_retry(url, params=route_params, timeout=18.0, attempts=2)
            if candidate.status_code == 200:
                resp = candidate
                used_provider = provider_name
                break
            failures.append(f"{provider_name}: HTTP {candidate.status_code}")
        except Exception as exc:
            failures.append(f"{provider_name}: {exc}")

    if resp is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Unable to reach OSRM routing services ({'; '.join(failures)}).",
        )

    payload = resp.json()
    routes = payload.get("routes") or []
    if not routes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No drivable road route found between the selected locations.",
        )

    route = routes[0]
    coords_lonlat = (route.get("geometry") or {}).get("coordinates") or []
    if len(coords_lonlat) < 2:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="OSRM returned an empty route geometry.",
        )

    # Convert [lon, lat] -> [lat, lon] for Leaflet & compute cumulative route meters
    route_points: List[List[float]] = [[float(c[1]), float(c[0])] for c in coords_lonlat]
    cumulative_m: List[float] = [0.0]
    for i in range(1, len(route_points)):
        seg_len = _haversine_meters(
            route_points[i - 1][0],
            route_points[i - 1][1],
            route_points[i][0],
            route_points[i][1],
        )
        cumulative_m.append(cumulative_m[-1] + seg_len)

    # Extract turn-by-turn steps from all legs
    steps: List[Dict[str, Any]] = []
    for leg in route.get("legs") or []:
        for s in leg.get("steps") or []:
            maneuver = s.get("maneuver") or {}
            loc = maneuver.get("location") or [start_lon, start_lat]
            steps.append({
                "instruction": _format_osrm_instruction(s),
                "maneuver_type": maneuver.get("type") or "continue",
                "maneuver_modifier": maneuver.get("modifier") or "straight",
                "street_name": s.get("name") or "",
                "distance_m": round(float(s.get("distance") or 0.0), 1),
                "duration_s": round(float(s.get("duration") or 0.0), 1),
                "location": [float(loc[1]), float(loc[0])],
            })

    # Vectorized point-to-segment distance using NumPy so even 3,000 km / 50,000-vertex
    # cross-India OSRM routes finish in milliseconds instead of timing out.
    pts_arr = np.asarray(route_points, dtype=np.float64)
    a_lat = pts_arr[:-1, 0]
    a_lon = pts_arr[:-1, 1]
    b_lat = pts_arr[1:, 0]
    b_lon = pts_arr[1:, 1]
    cum_arr = np.asarray(cumulative_m, dtype=np.float64)
    seg_lens = cum_arr[1:] - cum_arr[:-1]

    cos_lat = np.maximum(1e-6, np.cos(np.radians((a_lat + b_lat) * 0.5)))
    m_per_deg_lat = 111320.0
    m_per_deg_lon = m_per_deg_lat * cos_lat
    bx = (b_lon - a_lon) * m_per_deg_lon
    by = (b_lat - a_lat) * m_per_deg_lat
    ab2 = bx * bx + by * by
    ab2_valid = ab2 > 1e-9
    ab2_safe = np.where(ab2_valid, ab2, 1.0)

    # Pre-filter bounding box before exact distance checks
    deg_pad = (corridor_meters / m_per_deg_lat) + 0.02
    min_lat = float(np.min(pts_arr[:, 0])) - deg_pad
    max_lat = float(np.max(pts_arr[:, 0])) + deg_pad
    min_lon = float(np.min(pts_arr[:, 1])) - deg_pad
    max_lon = float(np.max(pts_arr[:, 1])) + deg_pad

    mapped_zones = _get_mapped_zones()
    nearby_zones: List[Dict[str, Any]] = []

    for zone in mapped_zones:
        z_lat = float(zone["latitude"])
        z_lon = float(zone["longitude"])
        if not (min_lat <= z_lat <= max_lat and min_lon <= z_lon <= max_lon):
            continue

        px = (z_lon - a_lon) * m_per_deg_lon
        py = (z_lat - a_lat) * m_per_deg_lat
        t = np.where(ab2_valid, np.clip((px * bx + py * by) / ab2_safe, 0.0, 1.0), 0.0)
        dx = px - t * bx
        dy = py - t * by
        d2 = dx * dx + dy * dy
        best_i = int(np.argmin(d2))

        best_t = float(t[best_i])
        c_lat = float(a_lat[best_i] + best_t * (b_lat[best_i] - a_lat[best_i]))
        c_lon = float(a_lon[best_i] + best_t * (b_lon[best_i] - a_lon[best_i]))
        best_dist = _haversine_meters(z_lat, z_lon, c_lat, c_lon)

        if best_dist <= corridor_meters:
            best_offset_m = float(cum_arr[best_i] + best_t * seg_lens[best_i])
            nearby_zones.append({
                **zone,
                "distance_from_route_m": round(best_dist, 1),
                "route_offset_m": round(best_offset_m, 1),
                "nearest_route_point": [round(c_lat, 6), round(c_lon, 6)],
            })

    nearby_zones.sort(key=lambda z: (z["route_offset_m"], z["distance_from_route_m"]))

    return {
        "provider": used_provider,
        "distance_meters": round(float(route.get("distance") or cumulative_m[-1]), 1),
        "duration_seconds": round(float(route.get("duration") or 0.0), 1),
        "corridor_meters": corridor_meters,
        "geometry": route_points,
        "steps": steps,
        "nearby_zones": nearby_zones,
        "nearby_count": len(nearby_zones),
    }
