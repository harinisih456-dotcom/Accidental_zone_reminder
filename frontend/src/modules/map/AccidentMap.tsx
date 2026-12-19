import { useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Circle,
  Polyline,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Navigation,
  Search,
  Play,
  Pause,
  RotateCcw,
  ArrowUpDown,
  LocateFixed,
  AlertTriangle,
  Volume2,
  VolumeX,
  Clock,
  Route as RouteIcon,
  ShieldAlert,
  ChevronRight,
  Crosshair,
  Loader2,
  X,
  ExternalLink,
  Copy,
  Check,
  MapPin,
} from "lucide-react";

import { zoneService, APDistrictBlackSpot, APDistrictsResponse } from "../data/services/zoneService";
import {
  routingService,
  GeocodeResult,
  RouteResponse,
  RouteHazardZone,
} from "../data/services/routingService";
import { AccidentZone } from "../data/types/zone";
import { GoogleMapsDirectionIcon } from "./GoogleMapsDirectionIcon";
import { speakAlert, unlockAudio } from "../alert/voiceAlert";

interface CurrentLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  speedKmh?: number | null;
  heading?: number | null;
  isDemo?: boolean;
}

interface AccidentMapProps {
  currentLocation?: CurrentLocation | null;
  isTrackingGps?: boolean;
  onToggleLiveTracking?: () => void;
  voiceMuted?: boolean;
  onToggleVoiceMuted?: () => void;
  warningRadiusM?: number;
  cautionRadiusM?: number;
}

interface MapPoint {
  latitude: number;
  longitude: number;
  label: string;
}

const FOCUS_REGIONS: {
  label: string;
  coord: [number, number];
  zoom: number;
  highlight?: boolean;
}[] = [
  { label: "Focus Kakinada", coord: [17.04, 82.18], zoom: 10, highlight: true },
  { label: "Andhra Pradesh", coord: [16.1, 80.7], zoom: 7 },
  { label: "Maharashtra", coord: [19.4, 75.5], zoom: 7 },
  { label: "Tamil Nadu", coord: [11.75, 79.1], zoom: 7 },
  { label: "Karnataka", coord: [14.5, 76.2], zoom: 7 },
  { label: "Uttar Pradesh", coord: [26.85, 80.9], zoom: 6 },
  { label: "West Bengal", coord: [23.6, 87.9], zoom: 7 },
  { label: "Rajasthan", coord: [26.9, 74.2], zoom: 6 },
  { label: "Gujarat", coord: [22.6, 72.0], zoom: 7 },
  { label: "Punjab", coord: [31.25, 75.95], zoom: 8 },
  { label: "All India", coord: [22.0, 79.0], zoom: 5 },
];

const PRESET_CORRIDORS: {
  label: string;
  start: MapPoint;
  end: MapPoint;
}[] = [
  {
    label: "Kakinada → Rajanagaram (ADB)",
    start: { latitude: 16.943738, longitude: 82.235061, label: "Kakinada, Andhra Pradesh" },
    end: { latitude: 17.08354, longitude: 81.904794, label: "Rajanagaram Junction, East Godavari" },
  },
  {
    label: "Kakinada → Kathipudi (NH-216)",
    start: { latitude: 16.943738, longitude: 82.235061, label: "Kakinada, Andhra Pradesh" },
    end: { latitude: 17.243894, longitude: 82.333098, label: "Kathipudi Junction, Kakinada" },
  },
  {
    label: "Visakhapatnam → Vijayawada",
    start: { latitude: 17.693553, longitude: 83.29213, label: "Visakhapatnam, Andhra Pradesh" },
    end: { latitude: 16.519153, longitude: 80.62382, label: "Vijayawada (NTR), Andhra Pradesh" },
  },
  {
    label: "Pune → Mumbai (NH-48)",
    start: { latitude: 18.5204, longitude: 73.8567, label: "Pune, Maharashtra" },
    end: { latitude: 19.076, longitude: 72.8777, label: "Mumbai, Maharashtra" },
  },
  {
    label: "Nashik → Sinnar (NH-60)",
    start: { latitude: 19.9975, longitude: 73.7898, label: "Nashik, Maharashtra" },
    end: { latitude: 19.8454, longitude: 73.9985, label: "Sinnar, Nashik, Maharashtra" },
  },
  {
    label: "Banga → Nawanshahr (PB)",
    start: { latitude: 31.2061, longitude: 75.8465, label: "Behram / Banga NH-344A, Punjab" },
    end: { latitude: 31.1276, longitude: 76.1177, label: "Nawanshahr, S.B.S. Nagar, Punjab" },
  },
  {
    label: "Hyderabad → Bibinagar (NH-163)",
    start: { latitude: 17.4486, longitude: 78.6815, label: "Ghatkesar / Uppal Corridor, Telangana" },
    end: { latitude: 17.4694, longitude: 78.7959, label: "AIIMS Bibinagar, Yadadri, Telangana" },
  },
  {
    label: "Bengaluru → Tumakuru (NH-48)",
    start: { latitude: 13.0358, longitude: 77.515, label: "Peenya / Nelamangala, Bengaluru, Karnataka" },
    end: { latitude: 13.3392, longitude: 77.114, label: "Tumakuru, Karnataka" },
  },
];

function formatCounts(accidentCount: number | null | undefined, fatalities: number | null | undefined): string | null {
  if (accidentCount === null || accidentCount === undefined) {
    if (fatalities === null || fatalities === undefined) return null;
    return `${fatalities} fatalities`;
  }
  if (fatalities === null || fatalities === undefined) {
    return `${accidentCount} accidents`;
  }
  return `${accidentCount} acc · ${fatalities} fatal`;
}

function getSourceShortLabel(source?: string | null, sourceUrl?: string | null): string {
  if (source === "NHAI_AWARDED_BLACKSPOT_PDF_2025_2026") return "NHAI Official PDF";
  if (source === "NHAI_BALANCE_BLACKSPOT_PDF_2026") return "NHAI Balance PDF";
  if (source === "MORTH_ANDHRA_PRADESH_BLACK_SPOTS_PDF") return "MoRTH AP PDF";
  if (source === "MORTH_STATE_BLACK_SPOTS_PDF") return "MoRTH Official PDF";
  if (source === "RAJYA_SABHA_UQ_2034_MORTH_2025") return "Parliament PDF";
  if (source && source.includes("MAHARASHTRA")) return "MH Police PDF";
  if (source && source.includes("PUNJAB")) return "Punjab .gov.in PDF";
  const url = (sourceUrl || "").toLowerCase();
  if (url.includes("sansad.in")) return "Parliament PDF";
  if (url.includes("nhai.gov.in")) return "NHAI Official PDF";
  if (url.includes("morth.gov.in")) return "MoRTH PDF";
  if (url.includes("s3waas.gov.in") && url.includes("20250124")) return "MH Police PDF";
  if (url.includes("s3waas.gov.in") && url.includes("20191220")) return "Punjab .gov.in PDF";
  if (url.includes("thehindu.com")) return "The Hindu";
  if (url.includes("deccanchronicle.com")) return "Deccan Chronicle";
  if (url.includes("indiatimes.com")) return "Times of India";
  if (url.includes("thefederal.com")) return "The Federal";
  if (url.includes("researchgate.net")) return "Research Study";
  if (url.includes("adb.org")) return "ADB Report";
  return "Verified Source";
}

function getDistrictColor(count: number, isKakinada: boolean): string {
  if (isKakinada) return "#E11D48";
  if (count >= 100) return "#B91C1C";
  if (count >= 40) return "#DC2626";
  return "#EF4444";
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earthRadius = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(((lon2 - lon1) * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.cos(((lon2 - lon1) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds: number): string {
  const totalMin = Math.max(1, Math.round(seconds / 60));
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

/* Google Maps-style Markers */
const startMarkerIcon = L.divIcon({
  className: "",
  html: `
    <div style="
      width: 28px; height: 28px; border-radius: 50%;
      background: #16a34a; border: 3px solid #ffffff;
      color: #ffffff; font-weight: 800; font-size: 13px;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 2px 8px rgba(0,0,0,0.35);
    ">A</div>
  `,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

const destinationMarkerIcon = L.divIcon({
  className: "",
  html: `
    <div style="display:flex;flex-direction:column;align-items:center;">
      <div style="
        width: 30px; height: 30px; border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        background: #ea4335; border: 3px solid #ffffff;
        box-shadow: 0 3px 10px rgba(0,0,0,0.4);
        display: flex; align-items: center; justify-content: center;
      ">
        <span style="transform:rotate(45deg);color:#ffffff;font-weight:800;font-size:12px;line-height:1;">B</span>
      </div>
    </div>
  `,
  iconSize: [30, 36],
  iconAnchor: [15, 34],
});

const createNavPuckIcon = (bearing: number) =>
  L.divIcon({
    className: "",
    html: `
      <div style="
        width: 36px; height: 36px; border-radius: 50%;
        background: rgba(66, 133, 244, 0.22);
        display: flex; align-items: center; justify-content: center;
      ">
        <div style="
          width: 26px; height: 26px; border-radius: 50%;
          background: #ffffff; border: 2px solid #1967d2;
          display: flex; align-items: center; justify-content: center;
          box-shadow: 0 2px 8px rgba(0,0,0,0.35);
          transform: rotate(${Math.round(bearing)}deg);
        ">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#1967d2">
            <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
          </svg>
        </div>
      </div>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });

const routeHazardIcon = (index: number, isActiveWarning: boolean, isSelected: boolean) => {
  const size = isActiveWarning ? 46 : isSelected ? 42 : 34;
  const ring = isActiveWarning
    ? "0 0 0 11px rgba(220,38,38,0.34), 0 5px 16px rgba(0,0,0,0.5)"
    : isSelected
      ? "0 0 0 9px rgba(26,115,232,0.42), 0 4px 14px rgba(0,0,0,0.45)"
      : "0 0 0 6px rgba(220,38,38,0.28), 0 3px 10px rgba(0,0,0,0.42)";
  const borderColor = isActiveWarning ? "#fef08a" : isSelected ? "#60a5fa" : "#ffffff";
  const label = isActiveWarning ? "!" : `${index + 1}`;
  return L.divIcon({
    className: "",
    html: `
      <div class="${isActiveWarning || isSelected ? "hazard-pulse-marker" : ""}" style="
        width: ${size}px; height: ${size}px;
        background: ${isActiveWarning ? "#991b1b" : "#dc2626"};
        border: 3.5px solid ${borderColor};
        border-radius: 50%;
        display: flex; align-items: center; justify-content: center;
        box-shadow: ${ring};
        color: #ffffff;
        font-size: ${isActiveWarning ? 20 : isSelected ? 16 : 13}px;
        font-weight: 900;
        cursor: pointer;
        line-height: 1;
      ">${label}</div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

const createDistrictDotIcon = (d: APDistrictBlackSpot, isKakinada: boolean) =>
  L.divIcon({
    className: "",
    html: `
      <div style="
        padding: 2px 7px;
        border-radius: 999px;
        background: ${isKakinada ? "rgba(190,18,60,0.9)" : "rgba(15,23,42,0.78)"};
        border: 1.5px solid ${isKakinada ? "#fef08a" : "rgba(255,255,255,0.85)"};
        color: #ffffff;
        font-size: 10px;
        font-weight: 700;
        white-space: nowrap;
        box-shadow: 0 1px 5px rgba(0,0,0,0.3);
      ">${d.district === "Dr.B.R.Ambedkar Konaseema" ? "Konaseema" : d.district.replace(" District, Kadapa.", "")} · ${d.blackspots_count}</div>
    `,
    iconSize: [84, 18],
    iconAnchor: [42, 9],
  });

const regularOfficialIcon = (isKakinada: boolean, isSelected: boolean, dimmedByRoute: boolean) => {
  const dot = isSelected ? 22 : dimmedByRoute ? 8 : isKakinada ? 15 : 12;
  const hit = 28;
  const bg = isKakinada ? "#E11D48" : "#DC2626";
  const border = isSelected ? "#1A73E8" : isKakinada ? "#FEF08A" : "#FFFFFF";
  const opacity = isSelected ? 1 : dimmedByRoute ? 0.38 : 1;
  const shadow = isSelected
    ? "0 0 0 6px rgba(26,115,232,0.38), 0 3px 10px rgba(0,0,0,0.42)"
    : isKakinada
      ? "0 0 0 3px rgba(225,29,72,0.3), 0 1px 4px rgba(0,0,0,0.35)"
      : "0 0 0 2px rgba(220,38,38,0.22), 0 1px 3px rgba(0,0,0,0.3)";
  return L.divIcon({
    className: "",
    html: `
      <div style="width:${hit}px;height:${hit}px;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:${opacity};">
        <div style="
          width:${dot}px;height:${dot}px;border-radius:50%;
          background:${bg};border:${isSelected ? 3.5 : 2}px solid ${border};
          box-shadow:${shadow};
        "></div>
      </div>
    `,
    iconSize: [hit, hit],
    iconAnchor: [hit / 2, hit / 2],
  });
};

const currentGpsIcon = L.divIcon({
  className: "",
  html: `
    <div style="
      width: 18px; height: 18px; background: #2563eb;
      border: 3px solid #ffffff; border-radius: 50%;
      box-shadow: 0 0 0 5px rgba(37,99,235,0.25);
    "></div>
  `,
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

interface FocusTarget {
  coord: [number, number];
  zoom?: number;
}

function MapViewportManager({
  routeGeometry,
  focusTarget,
  onFocusApplied,
  followLat,
  followLon,
  isFollowing,
  onUserDrag,
}: {
  routeGeometry: [number, number][] | null;
  focusTarget: FocusTarget | null;
  onFocusApplied: () => void;
  followLat: number | null;
  followLon: number | null;
  isFollowing: boolean;
  onUserDrag: () => void;
}) {
  const map = useMap();
  const lastPanRef = useRef<[number, number] | null>(null);
  const onFocusAppliedRef = useRef(onFocusApplied);
  const onUserDragRef = useRef(onUserDrag);
  onFocusAppliedRef.current = onFocusApplied;
  onUserDragRef.current = onUserDrag;

  // Ensure Leaflet always knows its live container size & release follow on user drag
  useEffect(() => {
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 100);
    const handleDragStart = () => {
      lastPanRef.current = null;
      onUserDragRef.current();
    };
    const handleResize = () => map.invalidateSize();
    map.on("dragstart", handleDragStart);
    window.addEventListener("resize", handleResize);
    return () => {
      window.clearTimeout(timer);
      map.off("dragstart", handleDragStart);
      window.removeEventListener("resize", handleResize);
    };
  }, [map]);

  useEffect(() => {
    if (routeGeometry && routeGeometry.length >= 2) {
      const bounds = L.latLngBounds(routeGeometry.map((p) => [p[0], p[1]]));
      map.fitBounds(bounds, { padding: [50, 50] });
    }
  }, [routeGeometry, map]);

  useEffect(() => {
    if (focusTarget) {
      map.setView(focusTarget.coord, focusTarget.zoom ?? 14, { animate: true });
      onFocusAppliedRef.current();
    }
  }, [focusTarget, map]);

  useEffect(() => {
    if (!isFollowing || followLat === null || followLon === null) return;
    if (
      lastPanRef.current &&
      haversineMeters(lastPanRef.current[0], lastPanRef.current[1], followLat, followLon) < 15
    ) {
      return;
    }
    lastPanRef.current = [followLat, followLon];
    map.panTo([followLat, followLon], { animate: true, duration: 0.3 });
  }, [isFollowing, followLat, followLon, map]);

  return null;
}

function MapClickPicker({
  pickMode,
  onPickPoint,
}: {
  pickMode: "none" | "start" | "end";
  onPickPoint: (lat: number, lon: number) => void;
}) {
  useMapEvents({
    click(e) {
      if (pickMode !== "none") {
        onPickPoint(e.latlng.lat, e.latlng.lng);
      }
    },
  });
  return null;
}

export default function AccidentMap({
  currentLocation,
  isTrackingGps = false,
  onToggleLiveTracking,
  voiceMuted = false,
  onToggleVoiceMuted,
  warningRadiusM = 500,
  cautionRadiusM = 1000,
}: AccidentMapProps) {
  const [zones, setZones] = useState<AccidentZone[]>([]);
  const [apDistricts, setApDistricts] = useState<APDistrictsResponse | null>(null);
  const [loadingZones, setLoadingZones] = useState(true);
  const [zoneError, setZoneError] = useState<string | null>(null);
  const [districtFilter, setDistrictFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [showAllSpots, setShowAllSpots] = useState(true);
  const [showDistrictZones, setShowDistrictZones] = useState(false);
  const [showDistrictLabels, setShowDistrictLabels] = useState(false);
  const [selectedSpot, setSelectedSpot] = useState<(AccidentZone & { distance_from_route_m?: number; route_offset_m?: number; hazardIndex?: number }) | null>(null);
  const [copiedCoords, setCopiedCoords] = useState(false);

  // Route planner state
  const [startPoint, setStartPoint] = useState<MapPoint | null>(null);
  const [endPoint, setEndPoint] = useState<MapPoint | null>(null);
  const [startQuery, setStartQuery] = useState("");
  const [endQuery, setEndQuery] = useState("");
  const [startSuggestions, setStartSuggestions] = useState<GeocodeResult[]>([]);
  const [endSuggestions, setEndSuggestions] = useState<GeocodeResult[]>([]);
  const [searchingField, setSearchingField] = useState<"start" | "end" | null>(null);
  const [pickMode, setPickMode] = useState<"none" | "start" | "end">("none");
  const [corridorMeters, setCorridorMeters] = useState<number>(1000);
  const [locatingGps, setLocatingGps] = useState(false);

  // Computed route state
  const [routeData, setRouteData] = useState<RouteResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"directions" | "hazards">("directions");
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);

  // Simulation state
  const [simPlaying, setSimPlaying] = useState(false);
  const [simSpeed, setSimSpeed] = useState<number>(2);
  const [simDistanceM, setSimDistanceM] = useState<number>(0);
  const [followCamera, setFollowCamera] = useState(true);
  const [followLiveGps, setFollowLiveGps] = useState(true);
  const spokenHazardIds = useRef<Set<string>>(new Set());

  // Load unified All-India + Andhra Pradesh & Kakinada accident zones + 26 AP district counts
  useEffect(() => {
    const load = async () => {
      try {
        setLoadingZones(true);
        setZoneError(null);
        const [zonesRes, districtsRes] = await Promise.all([
          zoneService.fetchZones({ limit: 1500, offset: 0 }),
          zoneService.fetchAPDistricts(),
        ]);
        setZones(Array.isArray(zonesRes.zones) ? zonesRes.zones : []);
        setApDistricts(districtsRes);
      } catch (err) {
        setZoneError(
          err instanceof Error ? err.message : "Failed to load accident zone data."
        );
      } finally {
        setLoadingZones(false);
      }
    };
    load();
  }, []);

  // Auto-populate start point when live GPS is already active and user hasn't chosen a start yet
  useEffect(() => {
    if (currentLocation && !currentLocation.isDemo && !startPoint) {
      setStartPoint({
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        label: `My GPS (${currentLocation.latitude.toFixed(4)}, ${currentLocation.longitude.toFixed(4)})`,
      });
      setStartQuery("My Current Location (GPS)");
    }
  }, [currentLocation, startPoint]);

  const availableStates = useMemo(() => {
    const s = new Set<string>();
    zones.forEach((z) => z.state && s.add(z.state));
    return Array.from(s).sort();
  }, [zones]);

  const availableDistricts = useMemo(() => {
    const s = new Set<string>();
    zones.forEach((z) => {
      if (stateFilter && z.state !== stateFilter) return;
      if (z.district) s.add(z.district);
    });
    return Array.from(s).sort();
  }, [zones, stateFilter]);

  const mappedZones = useMemo(() => {
    const nearbyIds = new Set(
      (routeData?.nearby_zones || []).map((nz) => String(nz.id || nz.black_spot_code))
    );
    return zones.filter((z) => {
      if (z.latitude === null || z.longitude === null) return false;
      if (stateFilter && z.state !== stateFilter) return false;
      if (districtFilter && z.district !== districtFilter) return false;
      // Avoid double-rendering spots already rendered as enlarged route hazards
      const key = String(z.id || z.black_spot_code);
      if (nearbyIds.has(key)) return false;
      return true;
    });
  }, [zones, stateFilter, districtFilter, routeData]);

  // Precompute cumulative distances along route geometry for smooth simulation
  const routeCumulativeM = useMemo(() => {
    const pts = routeData?.geometry || [];
    const cum: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + haversineMeters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    }
    return cum;
  }, [routeData]);

  const totalRouteMeters =
    routeCumulativeM.length > 0 ? routeCumulativeM[routeCumulativeM.length - 1] : 0;

  // Interpolated simulated vehicle position & bearing along real OSRM geometry
  const simVehicle = useMemo(() => {
    const pts = routeData?.geometry || [];
    if (pts.length < 2) return null;

    const target = Math.max(0, Math.min(simDistanceM, totalRouteMeters));
    let idx = 0;
    while (idx < routeCumulativeM.length - 2 && routeCumulativeM[idx + 1] < target) {
      idx++;
    }
    const segStart = routeCumulativeM[idx];
    const segEnd = routeCumulativeM[idx + 1];
    const frac = segEnd > segStart ? (target - segStart) / (segEnd - segStart) : 0;

    const a = pts[idx];
    const b = pts[idx + 1];
    const lat = a[0] + (b[0] - a[0]) * frac;
    const lon = a[1] + (b[1] - a[1]) * frac;
    const bearing = bearingDegrees(a[0], a[1], b[0], b[1]);

    return {
      latitude: lat,
      longitude: lon,
      bearing,
      segmentIndex: idx,
      traversedPath: [...pts.slice(0, idx + 1), [lat, lon] as [number, number]],
    };
  }, [routeData, routeCumulativeM, simDistanceM, totalRouteMeters]);

  // Active turn-by-turn step & distance to next turn
  const activeNavStep = useMemo(() => {
    if (!routeData || routeData.steps.length === 0) return null;
    const steps = routeData.steps;
    let accum = 0;
    for (let i = 0; i < steps.length; i++) {
      const nextAccum = accum + steps[i].distance_m;
      if (simDistanceM <= nextAccum || i === steps.length - 1) {
        return {
          index: i,
          current: steps[i],
          next: steps[i + 1] || null,
          distanceRemainingInStepM: Math.max(0, nextAccum - simDistanceM),
        };
      }
      accum = nextAccum;
    }
    return null;
  }, [routeData, simDistanceM]);

  // Active hazard proximity check during simulation (against real official black spots near route)
  const simHazardStatus = useMemo(() => {
    if (!simVehicle || !routeData || routeData.nearby_zones.length === 0) {
      return { nearest: null as RouteHazardZone | null, distanceM: null as number | null, level: "SAFE" as const };
    }
    let nearest: RouteHazardZone | null = null;
    let minDist = Infinity;

    for (const hz of routeData.nearby_zones) {
      if (hz.latitude === null || hz.longitude === null) continue;
      const d = haversineMeters(
        simVehicle.latitude,
        simVehicle.longitude,
        Number(hz.latitude),
        Number(hz.longitude)
      );
      if (d < minDist) {
        minDist = d;
        nearest = hz;
      }
    }

    if (!nearest || !Number.isFinite(minDist)) {
      return { nearest: null, distanceM: null, level: "SAFE" as const };
    }
    const warnRadius = nearest.warning_radius || 500;
    const level: "WARNING" | "CAUTION" | "SAFE" =
      minDist <= warnRadius ? "WARNING" : minDist <= 1000 ? "CAUTION" : "SAFE";
    return { nearest, distanceM: minDist, level };
  }, [simVehicle, routeData]);

  // Voice warning when approaching a mapped junction during simulation (uses global Mute toggle)
  useEffect(() => {
    if (!simPlaying || voiceMuted || !simHazardStatus.nearest) return;
    if (simHazardStatus.level !== "WARNING" && simHazardStatus.level !== "CAUTION") return;

    const id = `${simHazardStatus.level}:${String(simHazardStatus.nearest.id || simHazardStatus.nearest.black_spot_code)}`;
    if (spokenHazardIds.current.has(id)) return;
    spokenHazardIds.current.add(id);

    const dist = Math.round(simHazardStatus.distanceM || 0);
    const message =
      simHazardStatus.level === "WARNING"
        ? `Warning. Approaching accident-prone region: ${simHazardStatus.nearest.name}, ${dist} meters ahead. Slow down.`
        : `Caution. Accident-prone region ahead: ${simHazardStatus.nearest.name}, in ${dist} meters.`;

    speakAlert(message, {
      muted: voiceMuted,
      level: simHazardStatus.level,
      interrupt: true,
    });
  }, [simPlaying, voiceMuted, simHazardStatus]);

  // Live GPS proximity status against all mapped AP/Kakinada junctions (independent of simulation)
  const liveGpsHazard = useMemo(() => {
    if (!currentLocation || currentLocation.isDemo || zones.length === 0) {
      return { nearest: null as AccidentZone | null, distanceM: null as number | null, level: "SAFE" as const };
    }
    let nearest: AccidentZone | null = null;
    let minDist = Infinity;
    for (const z of zones) {
      if (z.latitude === null || z.longitude === null) continue;
      const d = haversineMeters(
        currentLocation.latitude,
        currentLocation.longitude,
        Number(z.latitude),
        Number(z.longitude)
      );
      if (d < minDist) {
        minDist = d;
        nearest = z;
      }
    }
    if (!nearest || !Number.isFinite(minDist)) {
      return { nearest: null, distanceM: null, level: "SAFE" as const };
    }
    const level: "WARNING" | "CAUTION" | "SAFE" =
      minDist <= warningRadiusM ? "WARNING" : minDist <= cautionRadiusM ? "CAUTION" : "SAFE";
    return { nearest, distanceM: minDist, level };
  }, [currentLocation, zones, warningRadiusM, cautionRadiusM]);

  // Animation loop advancing along the real road geometry
  useEffect(() => {
    if (!simPlaying || !routeData || totalRouteMeters <= 0) return;

    // Base simulated speed: ~400 m/s at 1x? No: 1x = 80 m/s (~288 km/h demo pace) or scale by route length so routes finish in ~30-90s cleanly!
    // Use real-feeling progression: ~60 m/s * speed (so 1x ≈ 216 km/h preview, 5x = fast highway preview)
    const metersPerSecond = Math.max(40, Math.min(250, totalRouteMeters / 90)) * (simSpeed / 2);

    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setSimDistanceM((prev) => {
        const next = prev + metersPerSecond * dt;
        if (next >= totalRouteMeters) {
          setSimPlaying(false);
          return totalRouteMeters;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [simPlaying, simSpeed, routeData, totalRouteMeters]);

  const handleGeocodeSearch = async (field: "start" | "end") => {
    const q = (field === "start" ? startQuery : endQuery).trim();
    if (q.length < 2) return;
    setSearchingField(field);
    setRouteError(null);
    try {
      const results = await routingService.geocode(q);
      if (field === "start") setStartSuggestions(results);
      else setEndSuggestions(results);
      if (results.length === 0) {
        setRouteError(`No locations found in India for "${q}". Try a city or highway name.`);
      }
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : "Location search failed.");
    } finally {
      setSearchingField(null);
    }
  };

  const handleUseMyLocation = () => {
    if (currentLocation && !currentLocation.isDemo) {
      setStartPoint({
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        label: "My Current Location (GPS)",
      });
      setStartQuery("My Current Location (GPS)");
      setFocusTarget({ coord: [currentLocation.latitude, currentLocation.longitude], zoom: 13 });
      return;
    }

    if (!navigator.geolocation) {
      setRouteError("Browser geolocation is not supported on this device.");
      return;
    }

    setLocatingGps(true);
    setRouteError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        let addr = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
        try {
          addr = await routingService.reverseGeocode(lat, lon);
        } catch {
          // keep coordinates fallback
        }
        const short = addr.split(",").slice(0, 2).join(",");
        setStartPoint({ latitude: lat, longitude: lon, label: short });
        setStartQuery(short);
        setFocusTarget({ coord: [lat, lon], zoom: 13 });
        setLocatingGps(false);
      },
      (err) => {
        setLocatingGps(false);
        setRouteError(`Unable to acquire GPS location (${err.message}). You can search or pick a start point on the map.`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleComputeRoute = async (
    overrideStart?: MapPoint,
    overrideEnd?: MapPoint,
    autoSimulate = false,
    overrideCorridorMeters?: number
  ) => {
    const s = overrideStart || startPoint;
    const e = overrideEnd || endPoint;
    const activeBuffer = overrideCorridorMeters ?? corridorMeters;
    if (!s || !e) {
      setRouteError("Please select both a starting point (A) and a destination area (B).");
      return;
    }

    setRouteLoading(true);
    setRouteError(null);
    setSimPlaying(false);
    setSimDistanceM(0);
    spokenHazardIds.current.clear();

    try {
      const res = await routingService.computeRoute(
        s.latitude,
        s.longitude,
        e.latitude,
        e.longitude,
        activeBuffer
      );
      setRouteData(res);
      setActiveTab(res.nearby_count > 0 ? "hazards" : "directions");
      if (autoSimulate) {
        setSimPlaying(true);
      }
    } catch (err) {
      setRouteData(null);
      setRouteError(err instanceof Error ? err.message : "Failed to compute driving route.");
    } finally {
      setRouteLoading(false);
    }
  };

  const handleMapPick = async (lat: number, lon: number) => {
    const mode = pickMode;
    setPickMode("none");
    let label = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    try {
      const full = await routingService.reverseGeocode(lat, lon);
      label = full.split(",").slice(0, 3).join(",");
    } catch {
      // keep coords
    }
    const pt = { latitude: lat, longitude: lon, label };
    if (mode === "start") {
      setStartPoint(pt);
      setStartQuery(label);
    } else if (mode === "end") {
      setEndPoint(pt);
      setEndQuery(label);
    }
  };

  const handleSwapEndpoints = () => {
    const prevStart = startPoint;
    const prevEnd = endPoint;
    setStartPoint(prevEnd);
    setEndPoint(prevStart);
    setStartQuery(prevEnd?.label || "");
    setEndQuery(prevStart?.label || "");
    if (prevStart && prevEnd) {
      handleComputeRoute(prevEnd, prevStart, false);
    }
  };

  const remainingDistanceM = Math.max(0, totalRouteMeters - simDistanceM);
  const remainingSeconds =
    routeData && totalRouteMeters > 0
      ? routeData.duration_seconds * (remainingDistanceM / totalRouteMeters)
      : 0;
  const hazardsAheadCount = routeData
    ? routeData.nearby_zones.filter((z) => z.route_offset_m >= simDistanceM - 100).length
    : 0;

  return (
    <div className="space-y-4 pb-16 lg:pb-0">
      {/* Top Official Dataset Metrics (Stitch Sharp Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-surface rounded-xl border border-border p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-muted">
            India Mapped Spots
          </p>
          <p className="text-2xl font-bold text-on-surface mt-1 tabular-nums">
            {zones.filter((z) => z.latitude !== null).length.toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-on-surface-muted mt-0.5">
            {availableStates.length} states · .gov.in &amp; NHAI PDFs
          </p>
        </div>
        <div className="bg-danger-container rounded-xl border border-red-200 p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wide text-on-danger-container">
            Kakinada Focus
          </p>
          <p className="text-2xl font-bold text-kakinada-focus mt-1 tabular-nums">
            {apDistricts ? `${apDistricts.kakinada_count}` : "—"}
            <span className="text-xs font-semibold text-on-danger-container/80 ml-1.5">
              · {zones.filter((z) => z.district === "Kakinada" && z.latitude !== null).length} pins
            </span>
          </p>
          <p className="text-[11px] text-on-danger-container/80 mt-0.5">
            NH-16, NH-216 &amp; ADB Road
          </p>
        </div>
        <div className="bg-surface rounded-xl border border-border p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-muted">
            Hazards In The Way
          </p>
          <p className="text-2xl font-bold text-danger mt-1 tabular-nums">
            {routeData ? routeData.nearby_count : "—"}
          </p>
          <p className="text-[11px] text-on-surface-muted mt-0.5">
            Within {formatDistance(corridorMeters)} corridor
          </p>
        </div>
        <div className="bg-surface rounded-xl border border-border p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-muted">
            Route Distance / ETA
          </p>
          <p className="text-lg font-bold text-primary mt-1.5 tabular-nums truncate">
            {routeData
              ? `${formatDistance(routeData.distance_meters)} · ${formatDuration(routeData.duration_seconds)}`
              : "Select A → B"}
          </p>
          <p className="text-[11px] text-on-surface-muted mt-0.5">OSRM OpenStreetMap</p>
        </div>
      </div>

      {/* Main Layout: Google Maps-Style Route Panel + Interactive Map */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Panel: Google Maps-Style Route Planner & Directions */}
        <div className="xl:col-span-4 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="bg-[#1a73e8] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Navigation className="w-5 h-5" />
                <h3 className="font-bold text-sm">Google Maps-Style Route Planner</h3>
              </div>
              {routeData && (
                <button
                  onClick={handleSwapEndpoints}
                  title="Swap origin and destination"
                  className="p-1.5 rounded-full hover:bg-white/20 transition"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="p-4 space-y-3">
              {/* Origin (Start Point A) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-green-600 text-white text-[10px] flex items-center justify-center font-bold">
                      A
                    </span>
                    Start Point
                  </label>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleUseMyLocation}
                      disabled={locatingGps}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                    >
                      {locatingGps ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <LocateFixed className="w-3 h-3" />
                      )}
                      My GPS
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickMode(pickMode === "start" ? "none" : "start")}
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        pickMode === "start" ? "text-green-700 underline" : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      <Crosshair className="w-3 h-3" />
                      {pickMode === "start" ? "Click Map..." : "Pick Map"}
                    </button>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={startQuery}
                    onChange={(e) => setStartQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleGeocodeSearch("start")}
                    placeholder="Search start city, highway or place..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleGeocodeSearch("start")}
                    disabled={searchingField === "start"}
                    className="rounded-lg bg-slate-100 hover:bg-slate-200 px-3 py-2 text-slate-700"
                    title="Search start location"
                  >
                    {searchingField === "start" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {startSuggestions.length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y max-h-40 overflow-y-auto bg-slate-50">
                    {startSuggestions.map((item, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          const pt = {
                            latitude: item.latitude,
                            longitude: item.longitude,
                            label: item.short_name || item.display_name,
                          };
                          setStartPoint(pt);
                          setStartQuery(item.display_name);
                          setStartSuggestions([]);
                          setFocusTarget({ coord: [item.latitude, item.longitude], zoom: 13 });
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 text-slate-700"
                      >
                        {item.display_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Destination (Point B) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[10px] flex items-center justify-center font-bold">
                      B
                    </span>
                    Destination Area
                  </label>
                  <button
                    type="button"
                    onClick={() => setPickMode(pickMode === "end" ? "none" : "end")}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      pickMode === "end" ? "text-red-700 underline" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    <Crosshair className="w-3 h-3" />
                    {pickMode === "end" ? "Click Map..." : "Pick Map"}
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={endQuery}
                    onChange={(e) => setEndQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleGeocodeSearch("end")}
                    placeholder="Where do you want to reach?"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleGeocodeSearch("end")}
                    disabled={searchingField === "end"}
                    className="rounded-lg bg-slate-100 hover:bg-slate-200 px-3 py-2 text-slate-700"
                    title="Search destination"
                  >
                    {searchingField === "end" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {endSuggestions.length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y max-h-40 overflow-y-auto bg-slate-50">
                    {endSuggestions.map((item, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          const pt = {
                            latitude: item.latitude,
                            longitude: item.longitude,
                            label: item.short_name || item.display_name,
                          };
                          setEndPoint(pt);
                          setEndQuery(item.display_name);
                          setEndSuggestions([]);
                          setFocusTarget({ coord: [item.latitude, item.longitude], zoom: 13 });
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 text-slate-700"
                      >
                        {item.display_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Corridor radius + Primary Get Directions CTA */}
              <div className="flex items-center gap-2 pt-1">
                <select
                  value={corridorMeters}
                  onChange={(e) => {
                    const nextBuf = Number(e.target.value);
                    setCorridorMeters(nextBuf);
                    if (startPoint && endPoint && routeData) {
                      handleComputeRoute(startPoint, endPoint, false, nextBuf);
                    }
                  }}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium bg-white"
                  title="Hazard corridor buffer around route"
                >
                  <option value={500}>500 m buffer</option>
                  <option value={1000}>1 km buffer</option>
                  <option value={2000}>2 km buffer</option>
                  <option value={5000}>5 km buffer</option>
                  <option value={10000}>10 km buffer</option>
                </select>

                <button
                  type="button"
                  onClick={() => handleComputeRoute(undefined, undefined, false)}
                  disabled={routeLoading || !startPoint || !endPoint}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[#1a73e8] hover:bg-[#1557b0] text-white px-4 py-2 text-sm font-bold disabled:opacity-50 transition"
                >
                  {routeLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RouteIcon className="w-4 h-4" />
                  )}
                  Get Directions
                </button>
              </div>

              {/* Quick Real Corridors */}
              <div className="pt-2 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">
                  Quick Highway Corridors (AP &amp; All India)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_CORRIDORS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        unlockAudio();
                        setStartPoint(preset.start);
                        setEndPoint(preset.end);
                        setStartQuery(preset.start.label);
                        setEndQuery(preset.end.label);
                        setStartSuggestions([]);
                        setEndSuggestions([]);
                        handleComputeRoute(preset.start, preset.end, true);
                      }}
                      className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {routeError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {routeError}
                </div>
              )}
            </div>
          </div>

          {/* Turn-by-Turn Directions & Route Hazards Drawer */}
          {routeData && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="flex border-b border-slate-200 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab("hazards")}
                  className={`flex-1 py-3 px-3 flex items-center justify-center gap-1.5 border-b-2 transition ${
                    activeTab === "hazards"
                      ? "border-red-600 text-red-700 bg-red-50/50"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                  Accident Zones Near Route ({routeData.nearby_count})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("directions")}
                  className={`flex-1 py-3 px-3 flex items-center justify-center gap-1.5 border-b-2 transition ${
                    activeTab === "directions"
                      ? "border-[#1a73e8] text-[#1a73e8] bg-blue-50/50"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Navigation className="w-4 h-4" />
                  Directions ({routeData.steps.length})
                </button>
              </div>

              <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
                {activeTab === "hazards" ? (
                  routeData.nearby_zones.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No mapped accident spots fall within{" "}
                      {formatDistance(corridorMeters)} of this route. Try widening the buffer (up to
                      10 km) or checking a highway corridor preset.
                    </div>
                  ) : (
                    routeData.nearby_zones.map((hz, idx) => (
                      <button
                        key={String(hz.id || hz.black_spot_code)}
                        type="button"
                        onClick={() => {
                          setSelectedSpot({ ...hz, hazardIndex: idx + 1 });
                          if (hz.latitude !== null && hz.longitude !== null) {
                            setFocusTarget({ coord: [Number(hz.latitude), Number(hz.longitude)], zoom: 14 });
                          }
                        }}
                        className="w-full text-left p-3.5 hover:bg-red-50/40 transition flex items-start gap-3"
                      >
                        <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{hz.name}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {hz.highway || hz.road_type} · {hz.district}, {hz.state}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold tabular-nums">
                              At {formatDistance(hz.route_offset_m)}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 font-semibold tabular-nums">
                              {Math.round(hz.distance_from_route_m)} m off route
                            </span>
                            {formatCounts(hz.accident_count, hz.fatalities) && (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold tabular-nums">
                                {formatCounts(hz.accident_count, hz.fatalities)}
                              </span>
                            )}
                            {hz.source_url && (
                              <a
                                href={hz.source_url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:text-primary font-semibold hover:underline"
                              >
                                {getSourceShortLabel(hz.source, hz.source_url)} ↗
                              </a>
                            )}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                      </button>
                    ))
                  )
                ) : (
                  routeData.steps.map((step, idx) => {
                    const isCurrent = activeNavStep?.index === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setFocusTarget({ coord: step.location, zoom: 14 })}
                        className={`w-full text-left p-3 flex items-start gap-3 transition ${
                          isCurrent ? "bg-blue-50" : "hover:bg-slate-50"
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isCurrent
                              ? "bg-[#1a73e8] text-white"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          <GoogleMapsDirectionIcon
                            maneuverType={step.maneuver_type}
                            modifier={step.maneuver_modifier}
                            className="w-4 h-4"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-900">
                            {step.instruction}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {formatDistance(step.distance_m)} · {formatDuration(step.duration_s)}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Interactive Google Maps-Style Map + Turn-by-Turn Navigation HUD */}
        <div className="xl:col-span-8 space-y-3">
          {/* Region Focus & Map Filter Bar */}
          <div className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mr-1">
                  Focus:
                </span>
                {FOCUS_REGIONS.map((reg) => (
                  <button
                    key={reg.label}
                    type="button"
                    onClick={() => setFocusTarget({ coord: reg.coord, zoom: reg.zoom })}
                    className={`px-2.5 py-1 rounded-full font-semibold border transition ${
                      reg.highlight
                        ? "bg-rose-600 text-white border-rose-700 hover:bg-rose-700"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {reg.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {onToggleLiveTracking && (
                  <button
                    type="button"
                    onClick={onToggleLiveTracking}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-bold border transition ${
                      isTrackingGps
                        ? "bg-green-600 text-white border-green-700 hover:bg-green-700"
                        : "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                    }`}
                  >
                    <LocateFixed className={`w-3.5 h-3.5 ${isTrackingGps ? "animate-pulse" : ""}`} />
                    {isTrackingGps ? "Live Tracking ON" : "Track Me Live"}
                  </button>
                )}
                {isTrackingGps && (
                  <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followLiveGps}
                      onChange={(e) => setFollowLiveGps(e.target.checked)}
                    />
                    Follow GPS
                  </label>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-green-600" />
                  Start (A)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-[#ea4335]" />
                  Destination (B)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-1.5 rounded bg-[#4285f4]" />
                  Route
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-red-600 ring-2 ring-red-200" />
                  Accident Spot
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-red-500/35 border border-red-600" />
                  District Risk Area
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium" title="Optional translucent district-level aggregate circles from Rajya Sabha UQ 2034 (not individual crash coordinates)">
                  <input
                    type="checkbox"
                    checked={showDistrictZones}
                    onChange={(e) => setShowDistrictZones(e.target.checked)}
                  />
                  AP District Totals (26)
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={showDistrictLabels}
                    onChange={(e) => setShowDistrictLabels(e.target.checked)}
                  />
                  Labels
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={showAllSpots}
                    onChange={(e) => setShowAllSpots(e.target.checked)}
                  />
                  {zones.filter((z) => z.latitude !== null).length} Spots
                </label>

                <select
                  value={stateFilter}
                  onChange={(e) => {
                    setStateFilter(e.target.value);
                    setDistrictFilter("");
                  }}
                  className="rounded-lg border border-border px-2.5 py-1 bg-surface text-xs font-medium"
                >
                  <option value="">All States ({availableStates.length})</option>
                  {availableStates.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>

                <select
                  value={districtFilter}
                  onChange={(e) => setDistrictFilter(e.target.value)}
                  className="rounded-lg border border-border px-2.5 py-1 bg-surface text-xs font-medium max-w-[160px]"
                >
                  <option value="">All Districts</option>
                  {availableDistricts.map((dist) => (
                    <option key={dist} value={dist}>
                      {dist}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Interactive Map Container with Google Maps-Style Navigation HUD Overlays */}
          <div className="relative bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            {/* Top Google Maps Green Turn-by-Turn Banner */}
            {routeData && activeNavStep && (
              <div className="absolute top-3 left-3 right-3 z-[1000] pointer-events-none flex flex-col gap-2 max-w-xl mx-auto">
                <div className="pointer-events-auto rounded-2xl bg-[#0F9D58] text-white shadow-lg overflow-hidden border border-white/20">
                  <div className="px-4 py-3 flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-[#0B8043] flex items-center justify-center shrink-0">
                      <GoogleMapsDirectionIcon
                        maneuverType={activeNavStep.current.maneuver_type}
                        modifier={activeNavStep.current.maneuver_modifier}
                        className="w-7 h-7 text-white"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-lg font-extrabold leading-tight">
                        {formatDistance(activeNavStep.distanceRemainingInStepM)}
                      </p>
                      <p className="text-sm font-semibold text-white/95 truncate">
                        {activeNavStep.current.instruction}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleVoiceMuted?.()}
                      className="p-2 rounded-full bg-white/15 hover:bg-white/25 transition"
                      title={voiceMuted ? "Unmute voice alerts" : "Mute voice alerts"}
                    >
                      {!voiceMuted ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                    </button>
                  </div>
                  {activeNavStep.next && (
                    <div className="bg-[#0B8043] px-4 py-1.5 text-xs text-white/90 flex items-center gap-2">
                      <span className="font-bold uppercase tracking-wide text-[10px] text-emerald-200">
                        Then
                      </span>
                      <GoogleMapsDirectionIcon
                        maneuverType={activeNavStep.next.maneuver_type}
                        modifier={activeNavStep.next.maneuver_modifier}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <span className="truncate">{activeNavStep.next.instruction}</span>
                    </div>
                  )}
                </div>

                {/* Live Black-Spot Proximity Alert during Simulation */}
                {simHazardStatus.nearest && simHazardStatus.level !== "SAFE" && (
                  <div
                    className={`pointer-events-auto rounded-xl px-4 py-2.5 shadow-lg border flex items-center gap-3 ${
                      simHazardStatus.level === "WARNING"
                        ? "bg-red-600 text-white border-red-300"
                        : "bg-amber-500 text-slate-950 border-amber-200"
                    }`}
                  >
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <div className="flex-1 min-w-0 text-xs">
                      <p className="font-extrabold uppercase tracking-wide">
                        {simHazardStatus.level === "WARNING"
                          ? `BLACK SPOT AHEAD (${Math.round(simHazardStatus.distanceM || 0)} m)`
                          : `ACCIDENT ZONE NEARBY (${Math.round(simHazardStatus.distanceM || 0)} m)`}
                      </p>
                      <p className="font-semibold truncate">
                        {simHazardStatus.nearest.name}
                        {formatCounts(
                          simHazardStatus.nearest.accident_count,
                          simHazardStatus.nearest.fatalities
                        )
                          ? ` · ${formatCounts(simHazardStatus.nearest.accident_count, simHazardStatus.nearest.fatalities)}`
                          : simHazardStatus.nearest.highway
                            ? ` · ${simHazardStatus.nearest.highway}`
                            : ""}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Live Real-GPS Alert Overlay (when user is physically moving without simulation) */}
            {!simPlaying && isTrackingGps && liveGpsHazard.nearest && liveGpsHazard.level !== "SAFE" && (
              <div className="absolute top-3 left-3 right-3 z-[1000] pointer-events-none max-w-lg mx-auto">
                <div
                  className={`pointer-events-auto rounded-xl px-4 py-3 shadow-lg border flex items-center gap-3 ${
                    liveGpsHazard.level === "WARNING"
                      ? "bg-red-600 text-white border-red-300"
                      : "bg-amber-500 text-slate-950 border-amber-200"
                  }`}
                >
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <div className="flex-1 min-w-0 text-xs">
                    <p className="font-extrabold uppercase tracking-wide">
                      {liveGpsHazard.level === "WARNING"
                        ? `LIVE ALERT: IN ACCIDENT REGION (${Math.round(liveGpsHazard.distanceM || 0)} m)`
                        : `LIVE CAUTION: APPROACHING (${Math.round(liveGpsHazard.distanceM || 0)} m)`}
                    </p>
                    <p className="font-semibold truncate">{liveGpsHazard.nearest.name}</p>
                  </div>
                  {onToggleVoiceMuted && (
                    <button
                      type="button"
                      onClick={onToggleVoiceMuted}
                      className="p-1.5 rounded-full bg-black/15 hover:bg-black/25 transition"
                      title={voiceMuted ? "Unmute voice alerts" : "Mute voice alerts"}
                    >
                      {!voiceMuted ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>
            )}

            {pickMode !== "none" && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[1000] rounded-full bg-slate-900 text-white px-4 py-2 text-xs font-bold shadow-lg">
                Click anywhere on the map to set{" "}
                {pickMode === "start" ? "Start Point (A)" : "Destination (B)"}
              </div>
            )}

            {/* Instant In-Map Floating Spot Details Overlay (opens right inside the visible map when ANY red spot is clicked) */}
            {selectedSpot && (
              <div
                onWheel={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="absolute bottom-3 left-3 z-[1000] w-[min(360px,calc(100%-24px))] bg-surface/95 backdrop-blur-md rounded-xl border border-border shadow-2xl overflow-hidden"
              >
                <div className="bg-surface-low border-b border-border px-3.5 py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1">
                      {selectedSpot.hazardIndex !== undefined && (
                        <span className="px-2 py-0.5 rounded-full bg-danger text-white text-[10px] font-bold uppercase tracking-wide">
                          In Your Way · #{selectedSpot.hazardIndex}
                        </span>
                      )}
                      {selectedSpot.district === "Kakinada" && (
                        <span className="px-2 py-0.5 rounded-full bg-kakinada-focus text-white text-[10px] font-bold uppercase tracking-wide">
                          Kakinada
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[10px] font-bold">
                        {getSourceShortLabel(selectedSpot.source, selectedSpot.source_url)}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold text-on-surface leading-snug line-clamp-2">
                      {selectedSpot.name}
                    </h4>
                    <p className="text-[11px] text-on-surface-muted truncate">
                      {selectedSpot.district}, {selectedSpot.state}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSpot(null)}
                    className="p-1 rounded-lg text-on-surface-muted hover:bg-slate-200 hover:text-on-surface shrink-0"
                    aria-label="Close spot details overlay"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-3 space-y-2.5 text-[11px]">
                  <div className="grid grid-cols-2 gap-1.5">
                    {selectedSpot.black_spot_code && (
                      <div className="rounded-md bg-surface-low border border-border px-2 py-1.5">
                        <span className="text-[9px] font-bold uppercase text-on-surface-muted block">ID</span>
                        <span className="font-mono font-semibold text-primary truncate block">
                          {selectedSpot.black_spot_code}
                        </span>
                      </div>
                    )}
                    {(selectedSpot.highway || selectedSpot.road_type) && (
                      <div className="rounded-md bg-surface-low border border-border px-2 py-1.5">
                        <span className="text-[9px] font-bold uppercase text-on-surface-muted block">Road</span>
                        <span className="font-semibold text-on-surface truncate block">
                          {selectedSpot.highway || selectedSpot.road_type}
                        </span>
                      </div>
                    )}
                    {selectedSpot.accident_count !== null && selectedSpot.accident_count !== undefined && (
                      <div className="rounded-md bg-surface-low border border-border px-2 py-1.5">
                        <span className="text-[9px] font-bold uppercase text-on-surface-muted block">Accidents</span>
                        <span className="font-bold text-on-surface tabular-nums block">
                          {selectedSpot.accident_count}
                        </span>
                      </div>
                    )}
                    {selectedSpot.fatalities !== null && selectedSpot.fatalities !== undefined && (
                      <div className="rounded-md bg-danger-container border border-red-200 px-2 py-1.5">
                        <span className="text-[9px] font-bold uppercase text-danger block">Fatalities</span>
                        <span className="font-bold text-on-danger-container tabular-nums block">
                          {selectedSpot.fatalities}
                        </span>
                      </div>
                    )}
                    {selectedSpot.distance_from_route_m !== undefined && (
                      <div className="rounded-md bg-danger-container border border-red-200 px-2 py-1.5">
                        <span className="text-[9px] font-bold uppercase text-danger block">Off Route</span>
                        <span className="font-bold text-danger tabular-nums block">
                          {Math.round(selectedSpot.distance_from_route_m)} m
                        </span>
                      </div>
                    )}
                    {selectedSpot.route_offset_m !== undefined && (
                      <div className="rounded-md bg-primary-container border border-blue-200 px-2 py-1.5">
                        <span className="text-[9px] font-bold uppercase text-on-primary-container block">Along Route</span>
                        <span className="font-bold text-on-primary-container tabular-nums block">
                          {formatDistance(selectedSpot.route_offset_m)}
                        </span>
                      </div>
                    )}
                    {selectedSpot.latitude !== null && selectedSpot.longitude !== null && (
                      <div className="rounded-md bg-surface-low border border-border px-2 py-1.5 col-span-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold text-on-surface tabular-nums">
                          {Number(selectedSpot.latitude).toFixed(5)}, {Number(selectedSpot.longitude).toFixed(5)}
                        </span>
                        <span className="text-[9px] font-semibold text-on-surface-muted uppercase">
                          Radius {selectedSpot.warning_radius || 500} m
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/70">
                    {selectedSpot.latitude !== null && selectedSpot.longitude !== null && (
                      <a
                        href={`https://www.google.com/maps?q=${selectedSpot.latitude},${selectedSpot.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary text-white font-semibold hover:bg-route-casing transition"
                      >
                        Google Maps <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {selectedSpot.source_url && (
                      <a
                        href={selectedSpot.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-safe-container border border-emerald-200 text-on-safe-container font-semibold hover:bg-emerald-100 transition"
                      >
                        Source <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}

            <MapContainer
              center={[16.95, 82.0]}
              zoom={8}
              minZoom={4}
              maxZoom={19}
              maxBounds={[
                [0.0, 58.0],
                [42.0, 106.0],
              ]}
              maxBoundsViscosity={0.2}
              dragging={true}
              scrollWheelZoom={true}
              doubleClickZoom={true}
              touchZoom={true}
              boxZoom={true}
              style={{ height: "min(640px, 72vh)", width: "100%" }}
            >
              <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              <MapViewportManager
                routeGeometry={routeData?.geometry || null}
                focusTarget={focusTarget}
                onFocusApplied={() => setFocusTarget(null)}
                followLat={
                  simPlaying && followCamera && simVehicle
                    ? simVehicle.latitude
                    : isTrackingGps && followLiveGps && currentLocation && !currentLocation.isDemo
                      ? currentLocation.latitude
                      : null
                }
                followLon={
                  simPlaying && followCamera && simVehicle
                    ? simVehicle.longitude
                    : isTrackingGps && followLiveGps && currentLocation && !currentLocation.isDemo
                      ? currentLocation.longitude
                      : null
                }
                isFollowing={Boolean(
                  (simPlaying && followCamera) ||
                    (isTrackingGps && followLiveGps && currentLocation && !currentLocation.isDemo)
                )}
                onUserDrag={() => {
                  if (followLiveGps) setFollowLiveGps(false);
                  if (simPlaying && followCamera) setFollowCamera(false);
                }}
              />

              <MapClickPicker pickMode={pickMode} onPickPoint={handleMapPick} />

              {/* 26 Official Andhra Pradesh District Black-Spot Risk Areas (subtle red halos; labels optional) */}
              {showDistrictZones &&
                (apDistricts?.districts || []).map((d) => {
                  if (d.latitude === null || d.longitude === null) return null;
                  const isKakinada = d.district.toLowerCase() === "kakinada";
                  const color = getDistrictColor(d.blackspots_count, isKakinada);
                  const radiusM = Math.max(9000, Math.sqrt(d.blackspots_count) * 2900);
                  return (
                    <div key={`dist-${d.district}`}>
                      <Circle
                        center={[d.latitude, d.longitude]}
                        radius={radiusM}
                        pathOptions={{
                          color,
                          fillColor: color,
                          fillOpacity: isKakinada ? 0.22 : 0.14,
                          weight: isKakinada ? 2.5 : 1.25,
                        }}
                      >
                        <Tooltip direction="top" opacity={0.95}>
                          {d.district}: {d.blackspots_count} official NH black spots (NH {d.highways})
                        </Tooltip>
                        <Popup>
                          <div className="text-xs space-y-1.5 min-w-[230px]">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                isKakinada
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-red-100 text-red-800"
                              }`}
                            >
                              {isKakinada ? "KAKINADA PRIORITY REGION" : "AP DISTRICT RISK REGION"}
                            </span>
                            <h4 className="font-bold text-sm text-slate-900">{d.district}</h4>
                            <p>
                              <strong>Official NH Black Spots:</strong>{" "}
                              <span className="font-extrabold text-red-700">{d.blackspots_count}</span>
                            </p>
                            <p>
                              <strong>Passing NHs:</strong> {d.highways}
                            </p>
                            <p>
                              <strong>Rectified:</strong> {d.short_term_completed} short-term ·{" "}
                              {d.long_term_completed} long-term
                            </p>
                            {d.source_url && (
                              <a
                                href={d.source_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-block font-semibold text-primary hover:underline pt-1"
                              >
                                Rajya Sabha UQ 2034 PDF ({d.source_date}) ↗
                              </a>
                            )}
                          </div>
                        </Popup>
                      </Circle>
                      {showDistrictLabels && (
                        <Marker
                          position={[d.latitude, d.longitude]}
                          icon={createDistrictDotIcon(d, isKakinada)}
                        >
                          <Popup>
                            <div className="text-xs space-y-1 min-w-[210px]">
                              <h4 className="font-bold text-sm text-slate-900">{d.district}</h4>
                              <p>
                                <strong>{d.blackspots_count}</strong> official NH black spots (NH {d.highways})
                              </p>
                              <p>
                                Rectified: {d.short_term_completed} short-term · {d.long_term_completed} long-term
                              </p>
                              {d.source_url && (
                                <a
                                  href={d.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-block font-semibold text-primary hover:underline"
                                >
                                  Official Source PDF ↗
                                </a>
                              )}
                            </div>
                          </Popup>
                        </Marker>
                      )}
                    </div>
                  );
                })}

              {/* Google Maps-style Route Polyline (outer casing + bright Google blue core) */}
              {routeData && routeData.geometry.length >= 2 && (
                <>
                  <Polyline
                    positions={routeData.geometry}
                    pathOptions={{ color: "#1967D2", weight: 9, opacity: 0.9 }}
                  />
                  <Polyline
                    positions={routeData.geometry}
                    pathOptions={{ color: "#4285F4", weight: 5.5, opacity: 1.0 }}
                  />
                </>
              )}

              {/* Traversed segment highlight during simulation */}
              {simVehicle && simVehicle.traversedPath.length >= 2 && (
                <Polyline
                  positions={simVehicle.traversedPath}
                  pathOptions={{ color: "#93c5fd", weight: 5.5, opacity: 0.9 }}
                />
              )}

              {/* Start Point Marker (A) */}
              {startPoint && (
                <Marker
                  position={[startPoint.latitude, startPoint.longitude]}
                  icon={startMarkerIcon}
                  zIndexOffset={900}
                >
                  <Popup>
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-green-700">Start Point (A)</p>
                      <p>{startPoint.label}</p>
                      <p className="text-slate-500">
                        {startPoint.latitude.toFixed(5)}, {startPoint.longitude.toFixed(5)}
                      </p>
                    </div>
                  </Popup>
                </Marker>
              )}

              {/* Destination Marker (B) */}
              {endPoint && (
                <Marker
                  position={[endPoint.latitude, endPoint.longitude]}
                  icon={destinationMarkerIcon}
                  zIndexOffset={900}
                >
                  <Popup>
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-red-600">Destination (B)</p>
                      <p>{endPoint.label}</p>
                      <p className="text-slate-500">
                        {endPoint.latitude.toFixed(5)}, {endPoint.longitude.toFixed(5)}
                      </p>
                    </div>
                  </Popup>
                </Marker>
              )}

              {/* Simulated Navigation Vehicle Puck */}
              {simVehicle && (
                <Marker
                  position={[simVehicle.latitude, simVehicle.longitude]}
                  icon={createNavPuckIcon(simVehicle.bearing)}
                  zIndexOffset={1000}
                />
              )}

              {/* Current Live GPS Marker */}
              {currentLocation && !currentLocation.isDemo && (
                <>
                  <Marker
                    position={[currentLocation.latitude, currentLocation.longitude]}
                    icon={currentGpsIcon}
                  >
                    <Popup>
                      <div className="text-xs">
                        <p className="font-bold text-blue-700">Your Live GPS Position</p>
                        <p>
                          {currentLocation.latitude.toFixed(5)}, {currentLocation.longitude.toFixed(5)}
                        </p>
                        <p>Accuracy: {Math.round(currentLocation.accuracy)} m</p>
                      </div>
                    </Popup>
                  </Marker>
                  <Circle
                    center={[currentLocation.latitude, currentLocation.longitude]}
                    radius={currentLocation.accuracy}
                    pathOptions={{ color: "#2563eb", fillOpacity: 0.08, weight: 1 }}
                  />
                </>
              )}

              {/* Accident-Prone Official Black Spots IN THE WAY (Enlarged & Highlighted) */}
              {(routeData?.nearby_zones || []).map((hz, idx) => {
                if (hz.latitude === null || hz.longitude === null) return null;
                const hzKey = String(hz.id || hz.black_spot_code);
                const isActiveWarn =
                  simHazardStatus.nearest &&
                  String(simHazardStatus.nearest.id || simHazardStatus.nearest.black_spot_code) === hzKey &&
                  simHazardStatus.level === "WARNING";
                const isSelected =
                  selectedSpot !== null &&
                  String(selectedSpot.id || selectedSpot.black_spot_code) === hzKey;
                return (
                  <div key={`route-hz-${hzKey}-${idx}`}>
                    <Polyline
                      positions={[
                        [Number(hz.latitude), Number(hz.longitude)],
                        hz.nearest_route_point,
                      ]}
                      pathOptions={{
                        color: "#b91c1c",
                        weight: 2.5,
                        dashArray: "5 5",
                        opacity: 0.85,
                      }}
                    />
                    <Circle
                      center={[Number(hz.latitude), Number(hz.longitude)]}
                      radius={Math.max(1200, hz.warning_radius || 500)}
                      pathOptions={{
                        color: isActiveWarn ? "#991b1b" : "#dc2626",
                        fillColor: "#ef4444",
                        fillOpacity: isActiveWarn ? 0.36 : isSelected ? 0.3 : 0.22,
                        weight: isActiveWarn ? 3.5 : isSelected ? 3 : 2.5,
                      }}
                    />
                    <Marker
                      position={[Number(hz.latitude), Number(hz.longitude)]}
                      icon={routeHazardIcon(idx, Boolean(isActiveWarn), isSelected)}
                      zIndexOffset={isActiveWarn ? 980 : isSelected ? 960 : 880}
                      eventHandlers={{
                        click: (e) => {
                          L.DomEvent.stopPropagation(e);
                          setCopiedCoords(false);
                          setSelectedSpot({ ...hz, hazardIndex: idx + 1 });
                        },
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -14]} opacity={0.95} interactive={false}>
                        {hz.name} · {Math.round(hz.distance_from_route_m)} m off route
                      </Tooltip>
                      <Popup>
                        <div className="text-xs space-y-1.5 min-w-[230px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[10px]">
                              IN YOUR WAY · #{idx + 1}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">
                              {Math.round(hz.distance_from_route_m)} m off route
                            </span>
                          </div>
                          <h4 className="font-bold text-sm text-red-700">{hz.name}</h4>
                          <p>
                            <strong>Location:</strong> {hz.district}, {hz.state}
                          </p>
                          <p>
                            <strong>Road:</strong> {hz.highway || hz.road_type}
                          </p>
                          {formatCounts(hz.accident_count, hz.fatalities) && (
                            <p>
                              <strong>Recorded:</strong> {formatCounts(hz.accident_count, hz.fatalities)}
                            </p>
                          )}
                          {hz.black_spot_code && (
                            <p>
                              <strong>ID:</strong> <span className="font-mono">{hz.black_spot_code}</span>
                            </p>
                          )}
                          <p>
                            <strong>Along route:</strong> {formatDistance(hz.route_offset_m)} from Start
                          </p>
                          {hz.source_url && (
                            <a
                              href={hz.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block font-semibold text-primary hover:underline pt-0.5"
                            >
                              Open {getSourceShortLabel(hz.source, hz.source_url)} ↗
                            </a>
                          )}
                        </div>
                      </Popup>
                    </Marker>
                  </div>
                );
              })}

              {/* All Mapped India + AP/Kakinada Spots (easy-click 26px hit target) */}
              {showAllSpots &&
                mappedZones.map((zone) => {
                  const isKakinada = zone.district === "Kakinada";
                  const zKey = String(zone.id || zone.black_spot_code);
                  const isSelected =
                    selectedSpot !== null &&
                    String(selectedSpot.id || selectedSpot.black_spot_code) === zKey;
                  const dimmedByRoute = Boolean(routeData && routeData.nearby_count > 0 && !isSelected);
                  return (
                    <Marker
                      key={`spot-${zKey}`}
                      position={[Number(zone.latitude), Number(zone.longitude)]}
                      icon={regularOfficialIcon(isKakinada, isSelected, dimmedByRoute)}
                      zIndexOffset={isSelected ? 950 : isKakinada ? 460 : 320}
                      eventHandlers={{
                        click: (e) => {
                          L.DomEvent.stopPropagation(e);
                          setCopiedCoords(false);
                          setSelectedSpot(zone);
                        },
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -8]} opacity={0.95} interactive={false}>
                        {zone.name} · {zone.district}
                      </Tooltip>
                      <Popup>
                        <div className="text-xs space-y-1.5 min-w-[230px]">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full font-bold text-[10px] ${
                              zone.source === "NHAI_AWARDED_BLACKSPOT_PDF_2025_2026"
                                ? "bg-emerald-100 text-emerald-800"
                                : zone.source === "MORTH_ANDHRA_PRADESH_BLACK_SPOTS_PDF"
                                  ? "bg-amber-100 text-amber-800"
                                  : isKakinada
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-red-100 text-red-800"
                            }`}
                          >
                            {getSourceShortLabel(zone.source, zone.source_url)}
                          </span>
                          <h4 className="font-bold text-sm text-red-700">{zone.name}</h4>
                          <p>
                            <strong>Location:</strong> {zone.district}, {zone.state}
                          </p>
                          {(zone.highway || zone.road_type) && (
                            <p>
                              <strong>Road:</strong> {zone.highway || zone.road_type}
                            </p>
                          )}
                          {formatCounts(zone.accident_count, zone.fatalities) && (
                            <p>
                              <strong>Recorded:</strong>{" "}
                              {formatCounts(zone.accident_count, zone.fatalities)}
                            </p>
                          )}
                          {zone.black_spot_code && (
                            <p>
                              <strong>ID:</strong> <span className="font-mono">{zone.black_spot_code}</span>
                            </p>
                          )}
                          {zone.source_url && (
                            <a
                              href={zone.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block font-semibold text-primary hover:underline pt-0.5"
                            >
                              Open {getSourceShortLabel(zone.source, zone.source_url)} ↗
                            </a>
                          )}
                        </div>
                      </Popup>
                    </Marker>
                  );
                })}
            </MapContainer>

            {/* Bottom Google Maps-Style Simulation Control & ETA Bar */}
            {routeData && (
              <div className="border-t border-slate-200 bg-white px-4 py-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <div>
                      <p className="text-lg font-extrabold text-[#137333] leading-none flex items-center gap-1.5">
                        <Clock className="w-4 h-4" />
                        {formatDuration(remainingSeconds)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {formatDistance(remainingDistanceM)} remaining ·{" "}
                        <strong className="text-red-600">{hazardsAheadCount}</strong> black spots ahead
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudio();
                        if (simDistanceM >= totalRouteMeters) {
                          setSimDistanceM(0);
                          spokenHazardIds.current.clear();
                        }
                        setSimPlaying((p) => !p);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a73e8] hover:bg-[#1557b0] text-white px-4 py-2 text-xs font-bold transition"
                    >
                      {simPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      {simPlaying ? "Pause" : simDistanceM > 0 && simDistanceM < totalRouteMeters ? "Resume" : "Simulate Drive"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSimPlaying(false);
                        setSimDistanceM(0);
                        spokenHazardIds.current.clear();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      title="Reset simulation to Start"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset
                    </button>

                    <select
                      value={simSpeed}
                      onChange={(e) => setSimSpeed(Number(e.target.value))}
                      className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold bg-white"
                      title="Simulation speed"
                    >
                      <option value={1}>1×</option>
                      <option value={2}>2×</option>
                      <option value={5}>5×</option>
                      <option value={10}>10×</option>
                    </select>

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium pl-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={followCamera}
                        onChange={(e) => setFollowCamera(e.target.checked)}
                      />
                      Follow
                    </label>
                  </div>
                </div>

                {/* Progress Scrubber along Real Route */}
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.round(totalRouteMeters))}
                  value={Math.round(simDistanceM)}
                  onChange={(e) => {
                    setSimPlaying(false);
                    setSimDistanceM(Number(e.target.value));
                  }}
                  className="w-full accent-[#1a73e8] cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Organized Selected Accident Spot Details Card (Stitch Polish — opens whenever ANY red spot is clicked) */}
          {selectedSpot && (
            <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
              <div className="bg-surface-low border-b border-border px-5 py-3.5 flex items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedSpot.hazardIndex !== undefined && (
                      <span className="px-2.5 py-0.5 rounded-full bg-danger text-white text-[10px] font-bold uppercase tracking-wide">
                        In Your Way · #{selectedSpot.hazardIndex}
                      </span>
                    )}
                    {selectedSpot.district === "Kakinada" && (
                      <span className="px-2.5 py-0.5 rounded-full bg-kakinada-focus text-white text-[10px] font-bold uppercase tracking-wide">
                        Kakinada Priority
                      </span>
                    )}
                    <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[10px] font-bold">
                      {getSourceShortLabel(selectedSpot.source, selectedSpot.source_url)}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-on-surface leading-snug">
                    {selectedSpot.name}
                  </h4>
                  <p className="text-xs text-on-surface-muted flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-danger shrink-0" />
                    {selectedSpot.district}, {selectedSpot.state}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSpot(null)}
                  className="p-1.5 rounded-lg text-on-surface-muted hover:bg-slate-200 hover:text-on-surface transition shrink-0"
                  title="Close details"
                  aria-label="Close spot details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 text-xs">
                  {selectedSpot.black_spot_code && (
                    <div className="bg-surface-low rounded-lg border border-border p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                        Black Spot ID
                      </span>
                      <span className="font-mono font-semibold text-primary mt-0.5 block">
                        {selectedSpot.black_spot_code}
                      </span>
                    </div>
                  )}

                  {(selectedSpot.highway || selectedSpot.road_type) && (
                    <div className="bg-surface-low rounded-lg border border-border p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                        Highway / Road
                      </span>
                      <span className="font-semibold text-on-surface mt-0.5 block">
                        {selectedSpot.highway || selectedSpot.road_type}
                      </span>
                    </div>
                  )}

                  {selectedSpot.official_priority && (
                    <div className="bg-surface-low rounded-lg border border-border p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                        Classification
                      </span>
                      <span className="font-semibold text-on-surface mt-0.5 block">
                        {selectedSpot.official_priority}
                      </span>
                    </div>
                  )}

                  <div className="bg-surface-low rounded-lg border border-border p-3">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                      Warning Radius
                    </span>
                    <span className="font-semibold text-on-surface tabular-nums mt-0.5 block">
                      {selectedSpot.warning_radius || 500} m
                    </span>
                  </div>

                  {selectedSpot.accident_count !== null && selectedSpot.accident_count !== undefined && (
                    <div className="bg-surface-low rounded-lg border border-border p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                        Recorded Accidents
                      </span>
                      <span className="text-base font-bold text-on-surface tabular-nums mt-0.5 block">
                        {selectedSpot.accident_count}
                      </span>
                    </div>
                  )}

                  {selectedSpot.fatalities !== null && selectedSpot.fatalities !== undefined && (
                    <div className="bg-danger-container rounded-lg border border-red-200 p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-danger block">
                        Recorded Fatalities
                      </span>
                      <span className="text-base font-bold text-on-danger-container tabular-nums mt-0.5 block">
                        {selectedSpot.fatalities}
                      </span>
                    </div>
                  )}

                  {selectedSpot.route_offset_m !== undefined && (
                    <div className="bg-primary-container rounded-lg border border-blue-200 p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-primary-container block">
                        Along Your Route
                      </span>
                      <span className="font-bold text-on-primary-container tabular-nums mt-0.5 block">
                        {formatDistance(selectedSpot.route_offset_m)} from Start
                      </span>
                    </div>
                  )}

                  {selectedSpot.distance_from_route_m !== undefined && (
                    <div className="bg-danger-container rounded-lg border border-red-200 p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-danger block">
                        Distance Off Route
                      </span>
                      <span className="font-bold text-danger tabular-nums mt-0.5 block">
                        {Math.round(selectedSpot.distance_from_route_m)} m
                      </span>
                    </div>
                  )}

                  {selectedSpot.latitude !== null && selectedSpot.longitude !== null && (
                    <div className="bg-surface-low rounded-lg border border-border p-3 col-span-2 sm:col-span-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                        Coordinates
                      </span>
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-0.5">
                        <span className="font-mono font-semibold text-on-surface tabular-nums">
                          {Number(selectedSpot.latitude).toFixed(6)}, {Number(selectedSpot.longitude).toFixed(6)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              `${Number(selectedSpot.latitude).toFixed(6)}, ${Number(selectedSpot.longitude).toFixed(6)}`
                            );
                            setCopiedCoords(true);
                            window.setTimeout(() => setCopiedCoords(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                        >
                          {copiedCoords ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedCoords ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedSpot.data_period_start && selectedSpot.data_period_end && (
                    <div className="bg-surface-low rounded-lg border border-border p-3">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-on-surface-muted block">
                        Study Period
                      </span>
                      <span className="font-semibold text-on-surface tabular-nums mt-0.5 block">
                        {selectedSpot.data_period_start.slice(0, 4)}–{selectedSpot.data_period_end.slice(0, 4)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border">
                  {selectedSpot.latitude !== null && selectedSpot.longitude !== null && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setFocusTarget({
                            coord: [Number(selectedSpot.latitude), Number(selectedSpot.longitude)],
                            zoom: 15,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-route-casing transition"
                      >
                        <LocateFixed className="w-3.5 h-3.5" />
                        Zoom to Spot
                      </button>
                      <a
                        href={`https://www.google.com/maps?q=${selectedSpot.latitude},${selectedSpot.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-on-surface hover:bg-surface-low transition"
                      >
                        Open in Google Maps
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </>
                  )}
                  {selectedSpot.source_url && (
                    <a
                      href={selectedSpot.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-safe-container border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-on-safe-container hover:bg-emerald-100 transition"
                    >
                      Source: {getSourceShortLabel(selectedSpot.source, selectedSpot.source_url)}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {loadingZones && (
            <div className="text-xs text-slate-500">Loading official black-spot coordinates...</div>
          )}
          {zoneError && (
            <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">
              {zoneError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
