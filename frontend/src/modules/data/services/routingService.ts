/**
 * Real road routing, geocoding, and black-spot corridor analysis client.
 * Communicates strictly with FastAPI /api/routing/* endpoints backed by OSRM & Nominatim.
 */

import { apiUrl } from '../../../config/api';
import { AccidentZone } from '../types/zone';

export interface GeocodeResult {
  display_name: string;
  short_name: string;
  latitude: number;
  longitude: number;
  type?: string;
}

export interface RouteStep {
  instruction: string;
  maneuver_type: string;
  maneuver_modifier: string;
  street_name: string;
  distance_m: number;
  duration_s: number;
  location: [number, number];
}

export interface RouteHazardZone extends AccidentZone {
  distance_from_route_m: number;
  route_offset_m: number;
  nearest_route_point: [number, number];
}

export interface RouteResponse {
  provider: string;
  distance_meters: number;
  duration_seconds: number;
  corridor_meters: number;
  geometry: [number, number][];
  steps: RouteStep[];
  nearby_zones: RouteHazardZone[];
  nearby_count: number;
}

export const routingService = {
  async geocode(query: string, limit = 6): Promise<GeocodeResult[]> {
    const sp = new URLSearchParams({ q: query, limit: String(limit) });
    const resp = await fetch(apiUrl(`/api/routing/geocode?${sp.toString()}`), {
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      let detail = `Geocoding failed (${resp.status})`;
      try {
        const body = await resp.json();
        if (body?.detail) detail = body.detail;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(detail);
    }
    const data = await resp.json();
    return Array.isArray(data.results) ? data.results : [];
  },

  async reverseGeocode(lat: number, lon: number): Promise<string> {
    const sp = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    const resp = await fetch(apiUrl(`/api/routing/reverse?${sp.toString()}`), {
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }
    const data = await resp.json();
    return data.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  },

  async computeRoute(
    startLat: number,
    startLon: number,
    endLat: number,
    endLon: number,
    corridorMeters = 1000
  ): Promise<RouteResponse> {
    const sp = new URLSearchParams({
      start_lat: String(startLat),
      start_lon: String(startLon),
      end_lat: String(endLat),
      end_lon: String(endLon),
      corridor_meters: String(corridorMeters),
    });
    const resp = await fetch(apiUrl(`/api/routing/route?${sp.toString()}`), {
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      let detail = `Routing failed (${resp.status})`;
      try {
        const body = await resp.json();
        if (body?.detail) detail = body.detail;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(detail);
    }
    return resp.json();
  },
};
