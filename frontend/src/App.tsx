import React, { useEffect, useMemo, useRef, useState } from "react";

import {
  Shield,
  LayoutDashboard,
  Radio,
  Map as MapIcon,
  BarChart3,
  Upload,
  Database,
  Info,
  MapPin,
  AlertTriangle,
  Activity,
  Navigation,
  RefreshCw,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  ExternalLink,
  TrendingUp,
  TableProperties,
  LocateFixed,
  Volume2,
  VolumeX,
} from "lucide-react";

import { ZoneList } from "./modules/data/components/ZoneList";

import LocationTracker, {
  LocationData,
} from "./modules/location/LocationTracker";

import AccidentMap from "./modules/map/AccidentMap";

import {
  loadMutedPreference,
  saveMutedPreference,
  speakAlert,
  stopSpeaking,
  testVoiceAlert,
  unlockAudio,
} from "./modules/alert/voiceAlert";

import {
  zoneService,
  HealthResponse,
  APDistrictsResponse,
} from "./modules/data/services/zoneService";
import { AccidentZone } from "./modules/data/types/zone";

type Page =
  | "dashboard"
  | "monitor"
  | "map"
  | "analysis"
  | "upload"
  | "sources"
  | "about";

interface ZoneStats {
  total_zones: number;
  high_risk_zones?: number;
  zones_with_coordinates: number;
  zones_without_coordinates: number;
  total_fatalities: number;
  total_accidents: number;
  states_count: number;
  states_represented: string[];
}

interface AnalysisZone {
  id?: string | number;
  name?: string | null;
  state?: string | null;
  district?: string | null;
  highway?: string | null;
  accident_count?: number | string | null;
  fatalities?: number | string | null;
  injuries?: number | string | null;
  severity?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
}

interface MonitorZone {
  id?: string | number;
  name?: string | null;
  state?: string | null;
  district?: string | null;
  highway?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  severity?: number | string | null;
  warning_radius?: number | string | null;
  source_url?: string | null;
  is_demo?: boolean;
}

interface MonitorNearestZone {
  zone: MonitorZone;
  distanceMeters: number;
}

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const formatNumber = (value: number): string => {
  return new Intl.NumberFormat("en-IN").format(
    Math.round(num(value))
  );
};

const textValue = (
  value: unknown,
  fallback = "Unknown"
): string => {
  if (value === null || value === undefined) {
    return fallback;
  }

  const valueText = String(value).trim();

  return valueText || fallback;
};

const parseCSV = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"') {
      if (quotes && next === '"') {
        cell += '"';
        i++;
      } else {
        quotes = !quotes;
      }
      continue;
    }

    if (char === "," && !quotes) {
      row.push(cell.trim());
      cell = "";
      continue;
    }

    if (
      (char === "\n" || char === "\r") &&
      !quotes
    ) {
      if (char === "\r" && next === "\n") {
        i++;
      }

      row.push(cell.trim());
      cell = "";

      if (row.some((item) => item.length > 0)) {
        rows.push(row);
      }

      row = [];
      continue;
    }

    cell += char;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());

    if (row.some((item) => item.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
};

const calculateDistanceMeters = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number => {
  const earthRadius = 6371000;

  const dLat =
    ((lat2 - lat1) * Math.PI) / 180;

  const dLon =
    ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) *
    Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);

  const c =
    2 *
    Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a)
    );

  return earthRadius * c;
};

const App: React.FC = () => {
  const [activePage, setActivePage] =
    useState<Page>("dashboard");

  const [currentLocation, setCurrentLocation] =
    useState<LocationData | null>(null);

  // Persistent Live GPS Tracking & Global Voice Alert state (survives tab switches)
  const [isTrackingGps, setIsTrackingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const [voiceMuted, setVoiceMuted] = useState<boolean>(() => loadMutedPreference());
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [warningRadiusM, setWarningRadiusM] = useState<number>(500);
  const [cautionRadiusM, setCautionRadiusM] = useState<number>(1000);
  const lastLiveAlertRef = useRef<Record<string, { level: "CAUTION" | "WARNING"; at: number }>>({});

  const toggleVoiceMuted = () => {
    setVoiceMuted((prev) => {
      const next = !prev;
      saveMutedPreference(next);
      if (next) {
        stopSpeaking();
        setVoiceStatus("Voice alerts muted.");
      } else {
        unlockAudio();
        setVoiceStatus("Voice alerts enabled.");
      }
      return next;
    });
  };

  const startLiveTracking = () => {
    unlockAudio();
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsError("Geolocation is not supported by this browser.");
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    const id = navigator.geolocation.watchPosition(
      (position) => {
        const rawSpeed = position.coords.speed;
        setCurrentLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speedKmh: rawSpeed !== null && Number.isFinite(rawSpeed) && rawSpeed >= 0 ? rawSpeed * 3.6 : null,
          heading: position.coords.heading !== null && Number.isFinite(position.coords.heading) ? position.coords.heading : null,
          timestamp: position.timestamp,
          isDemo: false,
        });
        setGpsError(null);
      },
      (err) => {
        switch (err.code) {
          case err.PERMISSION_DENIED:
            setGpsError("Location permission was denied. Please allow location access in your browser.");
            break;
          case err.POSITION_UNAVAILABLE:
            setGpsError("Location information is unavailable right now.");
            break;
          case err.TIMEOUT:
            setGpsError("Location request timed out. Retrying or move outdoors for a clearer GPS fix.");
            break;
          default:
            setGpsError("Unable to acquire your live GPS location.");
        }
        setIsTrackingGps(false);
        watchIdRef.current = null;
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 15000,
      }
    );
    watchIdRef.current = id;
    setIsTrackingGps(true);
  };

  const stopLiveTracking = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTrackingGps(false);
    stopSpeaking();
  };

  const toggleLiveTracking = () => {
    if (isTrackingGps) stopLiveTracking();
    else startLiveTracking();
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const [zoneStats, setZoneStats] =
    useState<ZoneStats | null>(null);

  const [analysisZones, setAnalysisZones] =
    useState<AnalysisZone[]>([]);

  const [monitorZones, setMonitorZones] =
    useState<MonitorZone[]>([]);

  const [analysisLoading, setAnalysisLoading] =
    useState(false);

  const [analysisError, setAnalysisError] =
    useState("");

  const [monitorLoading, setMonitorLoading] =
    useState(false);

  const [morthSummary, setMorthSummary] = useState<AccidentZone[]>([]);
  const [morthLoading, setMorthLoading] = useState(false);

  const [apDistricts, setApDistricts] = useState<APDistrictsResponse | null>(null);

  const [uploadFileName, setUploadFileName] =
    useState("");

  const [uploadRows, setUploadRows] =
    useState<string[][]>([]);

  const [uploadError, setUploadError] =
    useState("");

  const [healthInfo, setHealthInfo] =
    useState<HealthResponse | null>(null);

  const [healthStatus, setHealthStatus] =
    useState<"checking" | "online" | "offline">("checking");

  const [uploadValidation, setUploadValidation] = useState<{
    schemaType: "accident_zones" | "accident_records" | "unknown";
    missingColumns: string[];
    invalidCoordinates: number;
    validCoordinates: number;
  } | null>(null);

  const navigation = [
    {
      id: "dashboard" as Page,
      label: "Dashboard",
      icon: LayoutDashboard,
    },
    {
      id: "monitor" as Page,
      label: "Safety Monitor",
      icon: Radio,
    },
    {
      id: "map" as Page,
      label: "Accident Map",
      icon: MapIcon,
    },
    {
      id: "analysis" as Page,
      label: "Data Analysis",
      icon: BarChart3,
    },
    {
      id: "upload" as Page,
      label: "Upload Dataset",
      icon: Upload,
    },
    {
      id: "sources" as Page,
      label: "Data Sources",
      icon: Database,
    },
    {
      id: "about" as Page,
      label: "About Project",
      icon: Info,
    },
  ];

  const loadHealthStatus = async () => {
    setHealthStatus("checking");
    try {
      const health = await zoneService.fetchHealth();
      setHealthInfo(health);
      setHealthStatus(health.status === "healthy" ? "online" : "offline");
    } catch (error) {
      console.error("Failed to check backend health:", error);
      setHealthInfo(null);
      setHealthStatus("offline");
    }
  };

  const loadZoneStats = async () => {
    try {
      const stats =
        await zoneService.fetchZoneStats();

      setZoneStats(stats as ZoneStats);
    } catch (error) {
      console.error(
        "Failed to load zone statistics:",
        error
      );
    }
  };

const loadAnalysisData = async () => {
  setAnalysisLoading(true);
  setAnalysisError("");

  try {
    const response = await zoneService.fetchZones({
      limit: 1500,
      offset: 0,
    });
    console.log("Analysis request succeeded:", response);

    const extractRecords = (value: unknown): AnalysisZone[] => {
      if (Array.isArray(value)) {
        return value as AnalysisZone[];
      }

      if (!value || typeof value !== "object") {
        return [];
      }

      const obj = value as Record<string, unknown>;

      // Check common API response formats.
      const possibleKeys = [
        "zones",
        "data",
        "items",
        "results",
        "records",
      ];

      for (const key of possibleKeys) {
        const candidate = obj[key];

        if (Array.isArray(candidate)) {
          return candidate as AnalysisZone[];
        }

        if (candidate && typeof candidate === "object") {
          const nestedRecords = extractRecords(candidate);

          if (nestedRecords.length > 0) {
            return nestedRecords;
          }
        }
      }

      return [];
    };

    const records = extractRecords(response);

    console.log("Analysis API response:", response);
    console.log("Analysis records loaded:", records.length);
    console.log("First analysis record:", records[0]);

    setAnalysisZones(records);

    if (records.length === 0) {
      setAnalysisError(
        "The API responded, but no zone records were found. Check the browser console for the response format."
      );
    }
  } catch (error) {
  console.error("Failed to load analysis data:", error);

  setAnalysisZones([]);

  setAnalysisError(
    error instanceof Error
      ? `Analysis loading failed: ${error.message}`
      : "Analysis loading failed. Check the browser console."
  );
} finally {
  setAnalysisLoading(false);
}
};

  const loadMonitorZones = async () => {
    setMonitorLoading(true);

    try {
      const data = await zoneService.fetchZones({
        has_coordinates: true,
        limit: 1500,
        offset: 0,
      });

      setMonitorZones(
        Array.isArray(data.zones)
          ? (data.zones as MonitorZone[])
          : []
      );
    } catch (error) {
      console.error(
        "Failed to load official GPS monitor zones:",
        error
      );

      setMonitorZones([]);
    } finally {
      setMonitorLoading(false);
    }
  };

  const loadMorthSummary = async () => {
    setMorthLoading(true);
    try {
      const res = await zoneService.fetchMorthSummary();
      setMorthSummary(Array.isArray(res.records) ? res.records : []);
    } catch (error) {
      console.error("Failed to load MoRTH 2024 summary:", error);
      setMorthSummary([]);
    } finally {
      setMorthLoading(false);
    }
  };

  const loadAPDistricts = async () => {
    try {
      const res = await zoneService.fetchAPDistricts();
      setApDistricts(res);
    } catch (error) {
      console.error("Failed to load AP district black spots:", error);
      setApDistricts(null);
    }
  };

  useEffect(() => {
    loadHealthStatus();
    loadZoneStats();
    loadAnalysisData();
    loadMonitorZones();
    loadMorthSummary();
    loadAPDistricts();
  }, []);

  /*
   * LIVE MONITOR CALCULATIONS
   */

  const nearestMonitorZone =
    useMemo<MonitorNearestZone | null>(() => {
      if (!currentLocation) {
        return null;
      }

      const currentLat = Number(
        currentLocation.latitude
      );

      const currentLon = Number(
        currentLocation.longitude
      );

      if (
        !Number.isFinite(currentLat) ||
        !Number.isFinite(currentLon)
      ) {
        return null;
      }

      let nearest: MonitorNearestZone | null =
        null;

      monitorZones.forEach((zone) => {
        const latitude = Number(zone.latitude);
        const longitude = Number(zone.longitude);

        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude)
        ) {
          return;
        }

        const distanceMeters =
          calculateDistanceMeters(
            currentLat,
            currentLon,
            latitude,
            longitude
          );

        if (
          nearest === null ||
          distanceMeters <
          nearest.distanceMeters
        ) {
          nearest = {
            zone,
            distanceMeters,
          };
        }
      });

      return nearest;
    }, [currentLocation, monitorZones]);

  const monitorDistance =
    nearestMonitorZone?.distanceMeters ?? null;

  const monitorStatus =
    monitorDistance === null
      ? "SAFE"
      : monitorDistance <= warningRadiusM
        ? "WARNING"
        : monitorDistance <= cautionRadiusM
          ? "CAUTION"
          : "SAFE";

  const monitorStatusText =
    monitorDistance === null
      ? "Waiting for GPS"
      : monitorStatus === "WARNING"
        ? "Accident zone very close"
        : monitorStatus === "CAUTION"
          ? "Accident zone nearby"
          : "No immediate danger";

  // Global live voice alerts when the user physically moves into an accident-prone region
  useEffect(() => {
    if (!isTrackingGps || !currentLocation || currentLocation.isDemo || !nearestMonitorZone) {
      return;
    }
    const zoneKey = String(nearestMonitorZone.zone.id ?? nearestMonitorZone.zone.name ?? "zone");
    const dist = Math.round(nearestMonitorZone.distanceMeters);

    // Clear cooldown once user leaves the zone buffer
    if (dist > cautionRadiusM + 250) {
      delete lastLiveAlertRef.current[zoneKey];
      return;
    }

    if (voiceMuted || monitorStatus === "SAFE") return;

    const prev = lastLiveAlertRef.current[zoneKey];
    const now = Date.now();
    const shouldRepeat =
      !prev ||
      (prev.level === "CAUTION" && monitorStatus === "WARNING") ||
      (prev.level === monitorStatus && now - prev.at > 45000);

    if (!shouldRepeat) return;

    lastLiveAlertRef.current[zoneKey] = { level: monitorStatus, at: now };
    const name = textValue(nearestMonitorZone.zone.name, "accident-prone region");
    const msg =
      monitorStatus === "WARNING"
        ? `Warning. You are entering an accident-prone region: ${name}, ${dist} meters away. Please slow down.`
        : `Caution. Approaching accident-prone region: ${name}, in ${dist} meters.`;

    speakAlert(msg, {
      muted: voiceMuted,
      level: monitorStatus,
      interrupt: true,
      onStatus: setVoiceStatus,
    });
  }, [isTrackingGps, currentLocation, nearestMonitorZone, monitorStatus, voiceMuted, cautionRadiusM]);

  const districtJunctionBreakdown = useMemo(() => {
    const counts: Record<string, { mapped: number; total: number }> = {};
    analysisZones.forEach((zone) => {
      const dist = textValue(zone.district, "Other");
      if (!counts[dist]) counts[dist] = { mapped: 0, total: 0 };
      counts[dist].total += 1;
      const lat = Number(zone.latitude);
      const lon = Number(zone.longitude);
      if (zone.latitude !== null && zone.longitude !== null && Number.isFinite(lat) && Number.isFinite(lon)) {
        counts[dist].mapped += 1;
      }
    });
    return Object.entries(counts)
      .map(([district, val]) => ({ district, ...val }))
      .filter((item) => item.mapped > 0)
      .sort((a, b) =>
        a.district.toLowerCase() === "kakinada"
          ? -1
          : b.district.toLowerCase() === "kakinada"
            ? 1
            : b.mapped - a.mapped
      );
  }, [analysisZones]);

  const maxDistrictMapped = Math.max(
    1,
    ...districtJunctionBreakdown.map((item) => item.mapped)
  );

  const maxApDistrictBlackspots = Math.max(
    1,
    ...(apDistricts?.districts || []).map((d) => d.blackspots_count)
  );

  const topApDistricts = useMemo(() => {
    return (apDistricts?.districts || []).slice(0, 12);
  }, [apDistricts]);

  /*
   * COORDINATES
   */

  const coordinateAnalysis = useMemo(() => {
    let withCoordinates = 0;

    analysisZones.forEach((zone) => {
      const latitude = Number(
        zone.latitude
      );

      const longitude = Number(
        zone.longitude
      );

      if (
        Number.isFinite(latitude) &&
        Number.isFinite(longitude)
      ) {
        withCoordinates++;
      }
    });

    return {
      withCoordinates,
      withoutCoordinates:
        analysisZones.length -
        withCoordinates,
    };
  }, [analysisZones]);

  /*
   * PAGE RENDER
   */

  const renderPage = () => {
    switch (activePage) {
      case "dashboard":
        return (
          <div className="space-y-6">
            {/* Compact Dark Slate Hero Banner (Stitch Design System) */}
            <section className="rounded-2xl bg-hero-surface text-on-hero-surface p-6 lg:p-8 shadow-sm">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                <div className="space-y-2.5 max-w-2xl">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-kakinada-focus text-white text-xs font-semibold">
                    Andhra Pradesh · 26 Districts · Kakinada Priority
                  </span>

                  <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
                    Accident Zone Reminder
                  </h1>

                  <p className="text-slate-300 text-sm leading-relaxed">
                    Real-time road safety monitoring and Google Maps-style hazard navigation across
                    Andhra Pradesh, with priority coverage for Kakinada (NH-16, NH-216, and ADB Road).
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 shrink-0">
                  <button
                    onClick={() => setActivePage("map")}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-white hover:bg-route-casing transition"
                  >
                    <MapIcon className="w-4 h-4" />
                    Simulate Route on Map
                  </button>
                  <button
                    onClick={() => {
                      if (!isTrackingGps) startLiveTracking();
                      setActivePage("monitor");
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-safe px-5 py-3 text-sm font-semibold text-white hover:bg-hud-green transition"
                  >
                    <Navigation className="w-4 h-4" />
                    {isTrackingGps ? "Open Live Monitor" : "Start Live GPS Monitor"}
                  </button>
                </div>
              </div>
            </section>

            {/* 4 KPI Cards with Direct Source Links Under Respective Records */}
            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <StatCard
                title="AP Official NH Black Spots"
                value={apDistricts ? formatNumber(apDistricts.total_blackspots) : "—"}
                subtitle="26 districts · RS UQ 2034 (Aug 2025)"
                icon={<MapPin className="w-5 h-5" />}
                sourceLabel="Rajya Sabha UQ 2034 PDF"
                sourceUrl="https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
              />

              <StatCard
                title="Kakinada District Focus"
                value={apDistricts ? formatNumber(apDistricts.kakinada_count) : "—"}
                subtitle="NH-16 & NH-216 · 17 mapped junctions"
                icon={<AlertTriangle className="w-5 h-5 text-kakinada-focus" />}
                valueClassName="text-kakinada-focus"
                sourceLabel="NHAI AP-(02)-080 + RS UQ 2034"
                sourceUrl="https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_mis_sep-2026.pdf"
              />

              <StatCard
                title="All-India Mapped Spots"
                value={zoneStats ? formatNumber(zoneStats.zones_with_coordinates) : "—"}
                subtitle={`${zoneStats ? `${zoneStats.states_count} states · ${formatNumber(zoneStats.total_zones)} records` : "Loading dataset..."}`}
                icon={<Activity className="w-5 h-5" />}
                sourceLabel="NHAI / Police / MoRTH PDFs"
                sourceUrl="https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_mis_sep-2026.pdf"
              />

              <StatCard
                title="System Status"
                value={
                  healthStatus === "online"
                    ? "ONLINE"
                    : healthStatus === "offline"
                      ? "OFFLINE"
                      : "CHECKING"
                }
                subtitle={
                  healthInfo
                    ? healthInfo.persistent
                      ? "Connected to Supabase"
                      : "FastAPI · Live CSV dataset"
                    : healthStatus === "offline"
                      ? "Backend API unreachable"
                      : "Checking /api/health"
                }
                icon={<Shield className="w-5 h-5 text-safe" />}
                valueClassName={healthStatus === "online" ? "text-safe" : "text-danger"}
              />
            </section>

            {/* District Summary + Direct Source Links Under Every Record */}
            <section className="rounded-xl border border-border bg-surface p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-danger-container text-on-danger-container">
                    KAKINADA &amp; ANDHRA PRADESH COVERAGE
                  </span>
                  <h2 className="text-lg font-bold text-on-surface mt-1">
                    Official NH Black-Spot Records &amp; Rectification Progress
                  </h2>
                </div>
                <a
                  href="https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  Open Full Parliament PDF
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-danger-container rounded-lg border border-red-200 p-4">
                  <p className="text-xs text-on-danger-container font-medium">Kakinada Black Spots</p>
                  <p className="text-2xl font-bold text-kakinada-focus mt-1 tabular-nums">
                    {apDistricts ? formatNumber(apDistricts.kakinada_count) : "—"}
                  </p>
                  <a
                    href="https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline mt-1"
                  >
                    RS UQ 2034 (Row 11) ↗
                  </a>
                </div>
                <div className="bg-surface-low rounded-lg border border-border p-4">
                  <p className="text-xs text-on-surface-muted">Short-Term Completed (AP)</p>
                  <p className="text-2xl font-bold text-safe mt-1 tabular-nums">
                    {apDistricts ? formatNumber(apDistricts.total_short_term_completed) : "—"}
                  </p>
                  <a
                    href="https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline mt-1"
                  >
                    MoRTH Reply PDF ↗
                  </a>
                </div>
                <div className="bg-surface-low rounded-lg border border-border p-4">
                  <p className="text-xs text-on-surface-muted">Long-Term Completed (AP)</p>
                  <p className="text-2xl font-bold text-primary mt-1 tabular-nums">
                    {apDistricts ? formatNumber(apDistricts.total_long_term_completed) : "—"}
                  </p>
                  <a
                    href="https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_june25.pdf"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline mt-1"
                  >
                    NHAI Works PDF ↗
                  </a>
                </div>
                <div className="bg-surface-low rounded-lg border border-border p-4">
                  <p className="text-xs text-on-surface-muted">MoRTH 2024 National Ref.</p>
                  <p className="text-2xl font-bold text-on-surface mt-1 tabular-nums">
                    {morthSummary.length}
                  </p>
                  <a
                    href="https://morth.nic.in/road-accident-in-india"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline mt-1"
                  >
                    MoRTH Annual Report ↗
                  </a>
                </div>
              </div>

              {/* Top Priority AP Districts Table directly on Dashboard with clickable source links */}
              {apDistricts && apDistricts.districts.length > 0 && (
                <div className="pt-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-on-surface-muted">
                        <th className="py-2 pr-3">District</th>
                        <th className="py-2 px-3">Highways</th>
                        <th className="py-2 px-3 text-right">Black Spots</th>
                        <th className="py-2 px-3 text-right">Short-Term</th>
                        <th className="py-2 px-3 text-right">Long-Term</th>
                        <th className="py-2 pl-3 text-right">Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...apDistricts.districts]
                        .sort((a, b) =>
                          a.district.toLowerCase() === "kakinada"
                            ? -1
                            : b.district.toLowerCase() === "kakinada"
                              ? 1
                              : b.blackspots_count - a.blackspots_count
                        )
                        .slice(0, 8)
                        .map((d) => {
                          const isKkd = d.district.toLowerCase() === "kakinada";
                          return (
                            <tr
                              key={d.district}
                              className={`border-b border-border/60 last:border-0 ${isKkd ? "bg-danger-container" : "hover:bg-surface-low"}`}
                            >
                              <td className="py-2.5 pr-3 font-semibold text-on-surface">
                                {d.district}
                                {isKkd && (
                                  <span className="ml-2 px-2 py-0.5 text-[10px] rounded-full bg-kakinada-focus text-white font-bold">
                                    FOCUS
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-xs text-on-surface-secondary">NH {d.highways}</td>
                              <td className="py-2.5 px-3 text-right font-bold text-danger tabular-nums">
                                {d.blackspots_count}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-safe font-medium">
                                {d.short_term_completed}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-primary font-medium">
                                {d.long_term_completed}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <a
                                  href={d.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                >
                                  PDF ↗
                                </a>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section>
              <div className="mb-4">
                <h2 className="text-xl font-bold">
                  System Modules
                </h2>

                <p className="text-sm text-slate-500 mt-1">
                  Select a module to work with
                  the road-safety system.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                <ModuleCard
                  icon={<Radio />}
                  title="Safety Monitor"
                  description="Track the driver's current GPS location and monitor nearby risk zones."
                  onClick={() =>
                    setActivePage("monitor")
                  }
                />

                <ModuleCard
                  icon={<MapIcon />}
                  title="Accident Map"
                  description="Display accident-prone locations on an interactive map."
                  onClick={() =>
                    setActivePage("map")
                  }
                />

                <ModuleCard
                  icon={<BarChart3 />}
                  title="Data Analysis"
                  description="View graphs, charts, state-wise statistics and accident analysis."
                  onClick={() =>
                    setActivePage("analysis")
                  }
                />

                <ModuleCard
                  icon={<Upload />}
                  title="Upload Dataset"
                  description="Inspect and validate CSV accident datasets."
                  onClick={() =>
                    setActivePage("upload")
                  }
                />

                <ModuleCard
                  icon={<Database />}
                  title="Data Sources"
                  description="View the source and provenance of the stored accident data."
                  onClick={() =>
                    setActivePage("sources")
                  }
                />

                <ModuleCard
                  icon={<Info />}
                  title="About Project"
                  description="View the project objective, workflow, architecture and technology."
                  onClick={() =>
                    setActivePage("about")
                  }
                />
              </div>
            </section>
          </div>
        );

      case "monitor":
        return (
          <div className="space-y-6">
            <PageHeader
              icon={<Radio />}
              title="Safety Monitor"
              description="Track the driver's live location and monitor nearby accident-prone zones."
            />

            <LocationTracker
              currentLocation={currentLocation}
              isTracking={isTrackingGps}
              error={gpsError}
              voiceMuted={voiceMuted}
              voiceStatus={voiceStatus}
              warningRadiusM={warningRadiusM}
              cautionRadiusM={cautionRadiusM}
              onStartTracking={startLiveTracking}
              onStopTracking={stopLiveTracking}
              onToggleMute={toggleVoiceMuted}
              onTestVoice={() => testVoiceAlert(voiceMuted, setVoiceStatus)}
              onChangeAlertRadii={(w, c) => {
                setWarningRadiusM(w);
                setCautionRadiusM(c);
                lastLiveAlertRef.current = {};
              }}
              onOpenRouteSimulator={() => setActivePage("map")}
            />

            {monitorLoading && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center gap-3">
                <RefreshCw className="w-5 h-5 text-indigo-600 animate-spin" />

                <span className="text-sm text-slate-600">
                  Loading verified official GPS black spots...
                </span>
              </div>
            )}

            <section
              className={`rounded-2xl border-2 p-6 ${monitorStatus === "WARNING"
                  ? "bg-red-50 border-red-300"
                  : monitorStatus ===
                    "CAUTION"
                    ? "bg-amber-50 border-amber-300"
                    : "bg-green-50 border-green-300"
                }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                <div className="flex items-center gap-4">
                  <div
                    className={`w-16 h-16 rounded-2xl flex items-center justify-center ${monitorStatus ===
                        "WARNING"
                        ? "bg-red-500 text-white"
                        : monitorStatus ===
                          "CAUTION"
                          ? "bg-amber-500 text-white"
                          : "bg-green-500 text-white"
                      }`}
                  >
                    {monitorStatus ===
                      "WARNING" ? (
                      <AlertTriangle className="w-8 h-8" />
                    ) : (
                      <Shield className="w-8 h-8" />
                    )}
                  </div>

                  <div>
                    <p className="text-xs uppercase tracking-wider font-bold text-slate-500">
                      Current Safety Status
                    </p>

                    <h2
                      className={`text-3xl font-extrabold ${monitorStatus ===
                          "WARNING"
                          ? "text-red-700"
                          : monitorStatus ===
                            "CAUTION"
                            ? "text-amber-700"
                            : "text-green-700"
                        }`}
                    >
                      {monitorStatus}
                    </h2>

                    <p className="text-sm text-slate-600 mt-1">
                      {monitorStatusText}
                    </p>
                  </div>
                </div>

                <div className="text-left lg:text-right">
                  <p className="text-xs uppercase font-bold text-slate-500">
                    Nearest Zone
                  </p>

                  <p className="text-lg font-bold mt-1">
                    {nearestMonitorZone
                      ? textValue(
                        nearestMonitorZone.zone
                          .name,
                        "Unnamed Zone"
                      )
                      : "No zone detected"}
                  </p>

                  {nearestMonitorZone && (
                    <p className="text-sm text-slate-500">
                      {Math.round(
                        nearestMonitorZone.distanceMeters
                      )}{" "}
                      m away
                    </p>
                  )}
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              <MonitorInfoCard
                title="GPS Status"
                value={
                  currentLocation
                    ? "ACTIVE"
                    : "WAITING"
                }
                subtitle={
                  currentLocation
                    ? "Location received"
                    : "Start a ride"
                }
                icon={
                  <LocateFixed className="w-5 h-5" />
                }
              />

              <MonitorInfoCard
                title="Distance"
                value={
                  monitorDistance !==
                    null
                    ? `${Math.round(
                      monitorDistance
                    )} m`
                    : "—"
                }
                subtitle="To nearest official black spot"
                icon={
                  <Navigation className="w-5 h-5" />
                }
              />

              <MonitorInfoCard
                title="Zone"
                value={
                  nearestMonitorZone
                    ? textValue(
                      nearestMonitorZone.zone
                        .name,
                      "Unknown"
                    )
                    : "—"
                }
                subtitle={
                  nearestMonitorZone
                    ? textValue(
                      nearestMonitorZone.zone
                        .district
                    )
                    : "No nearby zone"
                }
                icon={
                  <MapPin className="w-5 h-5" />
                }
              />

              <MonitorInfoCard
                title="GPS Type"
                value={
                  currentLocation
                    ? "LIVE GPS"
                    : "INACTIVE"
                }
                subtitle={
                  currentLocation
                    ? "Browser GPS vs official spots"
                    : "Start live GPS or open map simulator"
                }
                icon={
                  <Activity className="w-5 h-5" />
                }
              />
            </section>

            <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <LocateFixed className="w-5 h-5" />
                  </div>

                  <div>
                    <h3 className="font-bold text-lg">
                      Current Location
                    </h3>

                    <p className="text-sm text-slate-500">
                      Driver GPS information
                    </p>
                  </div>
                </div>

                {currentLocation ? (
                  <div className="space-y-3">
                    <LocationRow
                      label="Latitude"
                      value={Number(
                        currentLocation.latitude
                      ).toFixed(6)}
                    />

                    <LocationRow
                      label="Longitude"
                      value={Number(
                        currentLocation.longitude
                      ).toFixed(6)}
                    />

                    <LocationRow
                      label="Accuracy"
                      value={`${Math.round(
                        Number(
                          currentLocation.accuracy ??
                          0
                        )
                      )} m`}
                    />
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-400">
                    <LocateFixed className="w-10 h-10 mx-auto mb-3" />

                    <p className="font-semibold">
                      GPS not started
                    </p>

                    <p className="text-sm mt-1">
                      Start the ride above to
                      receive location data.
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
                    <AlertTriangle className="w-5 h-5" />
                  </div>

                  <div>
                    <h3 className="font-bold text-lg">
                      Nearest Risk Zone
                    </h3>

                    <p className="text-sm text-slate-500">
                      Real-time proximity calculation
                    </p>
                  </div>
                </div>

                {nearestMonitorZone ? (
                  <div className="space-y-3">
                    <div className="bg-slate-50 rounded-xl p-4">
                      <p className="text-xs text-slate-500">
                        Zone
                      </p>

                      <p className="font-bold text-lg mt-1">
                        {textValue(
                          nearestMonitorZone.zone
                            .name,
                          "Unnamed Zone"
                        )}
                      </p>

                      <p className="text-sm text-slate-500 mt-1">
                        {textValue(
                          nearestMonitorZone.zone
                            .state
                        )}{" "}
                        ·{" "}
                        {textValue(
                          nearestMonitorZone.zone
                            .district
                        )}
                      </p>
                    </div>

                    <LocationRow
                      label="Distance"
                      value={`${Math.round(
                        nearestMonitorZone.distanceMeters
                      )} m`}
                    />

                    <LocationRow
                      label="Highway"
                      value={textValue(nearestMonitorZone.zone.highway, "Regional corridor")}
                    />

                    <LocationRow
                      label="Source"
                      value={
                        nearestMonitorZone.zone.is_demo
                          ? "Demo"
                          : nearestMonitorZone.zone.source_url
                            ? "Verified PDF / Report"
                            : "Official Dataset"
                      }
                    />
                    {nearestMonitorZone.zone.source_url && (
                      <a
                        href={nearestMonitorZone.zone.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline pt-1"
                      >
                        Open source document
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-400">
                    <MapPin className="w-10 h-10 mx-auto mb-3" />

                    <p className="font-semibold">
                      No nearby zone
                    </p>

                    <p className="text-sm mt-1">
                      Start live GPS above or use the Map Route Simulator.
                    </p>
                  </div>
                )}
              </div>
            </section>

            <div className="bg-safe-container border border-emerald-200 rounded-xl p-5">
              <div className="flex gap-3">
                <Activity className="w-5 h-5 text-safe shrink-0" />

                <div>
                  <p className="font-bold text-on-safe-container">
                    All-India + Andhra Pradesh Live Monitoring Active
                  </p>

                  <p className="text-sm text-emerald-900 mt-1">
                    Live GPS proximity alerts check your position against{" "}
                    <strong>{monitorZones.length}</strong> mapped black spots across{" "}
                    <strong>{zoneStats?.states_count ?? "—"} Indian states</strong> (including{" "}
                    <strong>17</strong> in Kakinada district and official 2025–2026{" "}
                    <code>nhai.gov.in</code> IDs such as <code>AP-(02)-080</code>).
                  </p>
                </div>
              </div>
            </div>

            <ZoneList
              currentLocation={currentLocation}
            />
          </div>
        );

      case "map":
        return (
          <div className="space-y-6">
            <PageHeader
              icon={<MapIcon />}
              title="Accident Map"
              description="View accident-prone locations together with the driver's current GPS position."
            />

            <AccidentMap
              currentLocation={currentLocation}
              isTrackingGps={isTrackingGps}
              onToggleLiveTracking={toggleLiveTracking}
              voiceMuted={voiceMuted}
              onToggleVoiceMuted={toggleVoiceMuted}
              warningRadiusM={warningRadiusM}
              cautionRadiusM={cautionRadiusM}
            />
          </div>
        );

      case "analysis":
        return (
          <div className="space-y-6">
            <PageHeader
              icon={<BarChart3 />}
              title="Data Analysis"
              description="Official Andhra Pradesh black-spot statistics, rectification progress, and mapped junction coverage."
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-on-surface">
                  Andhra Pradesh &amp; Kakinada Analytics
                </h2>

                <p className="text-sm text-on-surface-muted mt-1">
                  All {apDistricts?.total_districts ?? 26} AP districts from Rajya Sabha UQ 2034 (Aug 2025) and{" "}
                  {coordinateAnalysis.withCoordinates} mapped accident-prone junctions.
                </p>
              </div>

              <button
                onClick={() => {
                  loadHealthStatus();
                  loadZoneStats();
                  loadAnalysisData();
                  loadMorthSummary();
                  loadAPDistricts();
                }}
                disabled={analysisLoading || morthLoading}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-white px-4 py-2.5 text-sm font-semibold hover:bg-route-casing disabled:opacity-60 transition"
              >
                <RefreshCw
                  className={
                    analysisLoading || morthLoading
                      ? "w-4 h-4 animate-spin"
                      : "w-4 h-4"
                  }
                />

                Refresh Analysis
              </button>
            </div>

            {analysisError && (
              <div className="bg-caution-container border border-amber-200 rounded-xl p-4 text-sm text-on-caution-container">
                {analysisError}
              </div>
            )}

            {analysisLoading &&
              !apDistricts ? (
              <div className="bg-surface rounded-xl border border-border p-10 text-center">
                <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto" />

                <p className="mt-4 font-semibold">
                  Loading Andhra Pradesh analytics...
                </p>
              </div>
            ) : (
              <>
                <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <AnalysisStat
                    title="AP Black Spots"
                    value={formatNumber(apDistricts?.total_blackspots ?? 0)}
                    icon={<MapPin className="w-5 h-5" />}
                  />

                  <AnalysisStat
                    title="Kakinada Focus"
                    value={formatNumber(apDistricts?.kakinada_count ?? 0)}
                    icon={<AlertTriangle className="w-5 h-5 text-kakinada-focus" />}
                  />

                  <AnalysisStat
                    title="Short-Term Done"
                    value={formatNumber(apDistricts?.total_short_term_completed ?? 0)}
                    icon={<CheckCircle2 className="w-5 h-5 text-safe" />}
                  />

                  <AnalysisStat
                    title="Long-Term Done"
                    value={formatNumber(apDistricts?.total_long_term_completed ?? 0)}
                    icon={<TrendingUp className="w-5 h-5 text-primary" />}
                  />

                  <AnalysisStat
                    title="Mapped Pins"
                    value={formatNumber(coordinateAnalysis.withCoordinates)}
                    icon={<Database className="w-5 h-5" />}
                  />
                </section>

                <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  <ChartCard
                    title="Top 12 AP Districts by Official NH Black Spots"
                    description="Source: MoRTH reply to Rajya Sabha Unstarred Question No. 2034 (Aug 2025)."
                    icon={<BarChart3 className="w-5 h-5" />}
                  >
                    <div className="space-y-3">
                      {topApDistricts.map((d) => {
                        const isKkd = d.district.toLowerCase() === "kakinada";
                        return (
                          <div key={d.district}>
                            <div className="flex justify-between text-xs mb-1">
                              <span className={`font-semibold ${isKkd ? "text-kakinada-focus" : "text-on-surface"}`}>
                                {d.district}
                                {isKkd ? " (Focus)" : ""}
                              </span>
                              <span className="text-on-surface-secondary tabular-nums font-bold">
                                {d.blackspots_count}
                              </span>
                            </div>
                            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${isKkd ? "bg-kakinada-focus" : "bg-danger"}`}
                                style={{ width: `${(d.blackspots_count / maxApDistrictBlackspots) * 100}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </ChartCard>

                  <ChartCard
                    title="Mapped Accident-Prone Junctions by District"
                    description="Live counts across the 70 mapped AP map pins (NHAI, MoRTH & regional reports)."
                    icon={<MapPin className="w-5 h-5" />}
                  >
                    {districtJunctionBreakdown.length === 0 ? (
                      <EmptyChart />
                    ) : (
                      <div className="space-y-3">
                        {districtJunctionBreakdown.slice(0, 12).map((item) => {
                          const isKkd = item.district.toLowerCase() === "kakinada";
                          return (
                            <div key={item.district}>
                              <div className="flex justify-between text-xs mb-1">
                                <span className={`font-semibold ${isKkd ? "text-kakinada-focus" : "text-on-surface"}`}>
                                  {item.district}
                                  {isKkd ? " (Focus)" : ""}
                                </span>
                                <span className="text-on-surface-secondary tabular-nums font-bold">
                                  {item.mapped} mapped
                                </span>
                              </div>
                              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${isKkd ? "bg-kakinada-focus" : "bg-primary"}`}
                                  style={{ width: `${(item.mapped / maxDistrictMapped) * 100}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </ChartCard>
                </section>

                <ChartCard
                  title="Rectification Progress — Short-Term vs Long-Term Completed"
                  description="Completed engineering fixes reported across the top 10 districts (RS UQ 2034)."
                  icon={<TrendingUp className="w-5 h-5" />}
                >
                  <div className="space-y-4">
                    {topApDistricts.slice(0, 10).map((d) => {
                      const shortPct = d.blackspots_count > 0 ? Math.min(100, (d.short_term_completed / d.blackspots_count) * 100) : 0;
                      const longPct = d.blackspots_count > 0 ? Math.min(100, (d.long_term_completed / d.blackspots_count) * 100) : 0;
                      return (
                        <div key={`rect-${d.district}`} className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-on-surface">{d.district}</span>
                            <span className="text-on-surface-muted tabular-nums">
                              <strong className="text-safe">{d.short_term_completed}</strong>/{d.blackspots_count} short-term ·{" "}
                              <strong className="text-primary">{d.long_term_completed}</strong>/{d.blackspots_count} long-term
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-safe rounded-full" style={{ width: `${shortPct}%` }} />
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-primary rounded-full" style={{ width: `${longPct}%` }} />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </ChartCard>

                {apDistricts && apDistricts.districts.length > 0 && (
                  <ChartCard
                    title="Andhra Pradesh — All 26 Districts NH Black Spots (RS UQ 2034, Aug 2025)"
                    description="Official district-wise totals with direct link to the Parliament reply PDF under every row."
                    icon={<TableProperties className="w-5 h-5" />}
                  >
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-on-surface-muted">
                            <th className="py-2 pr-4">District</th>
                            <th className="py-2 px-3">Passing NHs</th>
                            <th className="py-2 px-3 text-right">Black Spots</th>
                            <th className="py-2 px-3 text-right">Short-Term</th>
                            <th className="py-2 px-3 text-right">Long-Term</th>
                            <th className="py-2 pl-3 text-right">Source</th>
                          </tr>
                        </thead>
                        <tbody>
                          {apDistricts.districts.map((d) => {
                            const isKakinada = d.district.toLowerCase() === "kakinada";
                            return (
                              <tr
                                key={d.district}
                                className={`border-b border-border/60 ${isKakinada ? "bg-danger-container font-semibold" : "hover:bg-surface-low"}`}
                              >
                                <td className="py-2.5 pr-4">
                                  {d.district}
                                  {isKakinada && (
                                    <span className="ml-2 px-2 py-0.5 text-[10px] rounded-full bg-kakinada-focus text-white font-bold">
                                      FOCUS
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-xs text-on-surface-secondary">NH {d.highways}</td>
                                <td className="py-2.5 px-3 text-right font-bold text-danger tabular-nums">{d.blackspots_count}</td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-safe">{d.short_term_completed}</td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-primary">{d.long_term_completed}</td>
                                <td className="py-2.5 pl-3 text-right">
                                  <a
                                    href={d.source_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                  >
                                    PDF ↗
                                  </a>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </ChartCard>
                )}

                {/* ===================================================== */}
                {/* MORTH 2024 NATIONAL MACRO REFERENCE SUMMARY           */}
                {/* ===================================================== */}
                <section className="space-y-4 pt-4 border-t border-border">
                  <div className="bg-primary-container border border-blue-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-on-primary-container border border-blue-200">
                        MoRTH 2024 NATIONAL REPORT (REFERENCE)
                      </span>
                      <h2 className="text-lg font-bold text-on-surface mt-2">
                        State Highway &amp; Million-Plus City Summary ({morthSummary.length} rows)
                      </h2>
                      <p className="text-xs text-on-surface-secondary mt-1">
                        National macro reference from MoRTH Road Accidents in India 2024 (kept separate from AP map pins).
                      </p>
                    </div>
                    <a
                      href="https://morth.nic.in/road-accident-in-india"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline shrink-0"
                    >
                      MoRTH Report ↗
                    </a>
                  </div>

                  {morthSummary.length > 0 && (
                    <ChartCard
                      title="MoRTH 2024 State Highway & City Totals"
                      description="Top 25 national reference records ordered by reported accidents."
                      icon={<TableProperties className="w-5 h-5" />}
                    >
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-on-surface-muted">
                              <th className="py-2 pr-4">Area / Network</th>
                              <th className="py-2 px-4">State</th>
                              <th className="py-2 px-4 text-right">Accidents</th>
                              <th className="py-2 px-4 text-right">Fatalities</th>
                              <th className="py-2 pl-4 text-right">Severity</th>
                            </tr>
                          </thead>
                          <tbody>
                            {morthSummary.slice(0, 25).map((m) => (
                              <tr key={m.black_spot_code || m.id} className="border-b border-border/60 hover:bg-surface-low">
                                <td className="py-2 pr-4 font-semibold">{m.name}</td>
                                <td className="py-2 px-4">{m.state}</td>
                                <td className="py-2 px-4 text-right font-bold tabular-nums">{formatNumber(num(m.accident_count))}</td>
                                <td className="py-2 px-4 text-right text-danger font-semibold tabular-nums">{formatNumber(num(m.fatalities))}</td>
                                <td className="py-2 pl-4 text-right tabular-nums">{m.severity ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </ChartCard>
                  )}
                </section>
              </>
            )}
          </div>
        );

      case "upload":
        return (
          <div className="space-y-6">
            <PageHeader
              icon={<Upload />}
              title="Upload Dataset"
              description="Inspect and validate a CSV dataset before importing it into the Data Module."
            />

            <div className="bg-white rounded-2xl border border-slate-200 p-6">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <FileSpreadsheet className="w-6 h-6" />
                </div>

                <div>
                  <h3 className="font-bold text-lg">
                    Select CSV Dataset
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    Preview and validate a CSV locally.
                    This does not overwrite your backend
                    dataset.
                  </p>
                </div>
              </div>

              <label className="mt-6 flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-2xl p-8 cursor-pointer hover:border-indigo-400 transition">
                <Upload className="w-10 h-10 text-indigo-600" />

                <span className="mt-3 font-semibold">
                  Choose CSV file
                </span>

                <span className="text-sm text-slate-500 mt-1">
                  CSV files only
                </span>

                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(event) => {
                    const file =
                      event.target.files?.[0];

                    setUploadError("");
                    setUploadRows([]);
                    setUploadFileName("");
                    setUploadValidation(null);

                    if (!file) return;

                    if (
                      !file.name
                        .toLowerCase()
                        .endsWith(".csv")
                    ) {
                      setUploadError(
                        "Please select a CSV file."
                      );
                      return;
                    }

                    setUploadFileName(
                      file.name
                    );

                    const reader =
                      new FileReader();

                    reader.onload = () => {
                      const text = String(
                        reader.result ?? ""
                      );

                      const rows =
                        parseCSV(text);

                      if (rows.length === 0) {
                        setUploadError(
                          "The selected CSV is empty."
                        );
                        return;
                      }

                      const headers = rows[0].map((h) => h.trim());
                      const zoneRequired = ["name", "state", "district", "source"];
                      const recordRequired = [
                        "accident_id",
                        "accident_datetime",
                        "state",
                        "district_or_city",
                        "severity",
                        "persons_injured",
                        "persons_killed",
                        "record_status",
                      ];

                      const hasRecordMarkers = headers.includes("accident_id") || headers.includes("accident_datetime");
                      const schemaType = hasRecordMarkers
                        ? "accident_records"
                        : headers.includes("name") || headers.includes("district")
                          ? "accident_zones"
                          : "unknown";

                      const required =
                        schemaType === "accident_records"
                          ? recordRequired
                          : zoneRequired;
                      const missingColumns = required.filter(
                        (col) => !headers.includes(col)
                      );

                      const latIdx = headers.indexOf("latitude");
                      const lonIdx = headers.indexOf("longitude");
                      let invalidCoordinates = 0;
                      let validCoordinates = 0;

                      if (latIdx !== -1 && lonIdx !== -1) {
                        rows.slice(1).forEach((r) => {
                          const rawLat = (r[latIdx] ?? "").trim();
                          const rawLon = (r[lonIdx] ?? "").trim();
                          if (!rawLat && !rawLon) return;
                          const lat = Number(rawLat);
                          const lon = Number(rawLon);
                          if (
                            !Number.isFinite(lat) ||
                            !Number.isFinite(lon) ||
                            lat < -90 ||
                            lat > 90 ||
                            lon < -180 ||
                            lon > 180
                          ) {
                            invalidCoordinates++;
                          } else {
                            validCoordinates++;
                          }
                        });
                      }

                      setUploadValidation({
                        schemaType,
                        missingColumns,
                        invalidCoordinates,
                        validCoordinates,
                      });
                      setUploadRows(rows);
                    };

                    reader.onerror = () => {
                      setUploadError(
                        "Could not read the selected file."
                      );
                    };

                    reader.readAsText(file);
                  }}
                />
              </label>

              {uploadFileName && (
                <div className="mt-5 flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl p-4">
                  <CheckCircle2 className="w-5 h-5 text-green-600" />

                  <div>
                    <p className="font-semibold text-green-800">
                      {uploadFileName}
                    </p>

                    <p className="text-xs text-green-700">
                      {Math.max(
                        0,
                        uploadRows.length - 1
                      )}{" "}
                      data rows detected
                    </p>
                  </div>
                </div>
              )}

              {uploadValidation && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                  <p className="font-semibold text-slate-800">
                    Local Schema Validation ({uploadValidation.schemaType})
                  </p>
                  {uploadValidation.missingColumns.length > 0 ? (
                    <p className="text-red-700 font-medium">
                      Missing required columns: {uploadValidation.missingColumns.join(", ")}
                    </p>
                  ) : (
                    <p className="text-emerald-700 font-medium">
                      All required schema columns present.
                    </p>
                  )}
                  <p className="text-slate-600">
                    Valid GPS rows: <strong>{uploadValidation.validCoordinates}</strong> · Invalid coordinate rows: <strong>{uploadValidation.invalidCoordinates}</strong>
                  </p>
                  <p className="text-slate-500">
                    Note: Browser preview validates locally only; use backend CLI (`python -m api.services.data_service` or `accident_record_service`) to ingest into storage.
                  </p>
                </div>
              )}

              {uploadError && (
                <div className="mt-5 flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl p-4 text-red-700">
                  <XCircle className="w-5 h-5" />

                  <span className="text-sm font-medium">
                    {uploadError}
                  </span>
                </div>
              )}
            </div>

            {uploadRows.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6">
                <div className="mb-5">
                  <h3 className="font-bold text-lg">
                    CSV Preview
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    Showing the first 10 rows.
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b">
                        {uploadRows[0].map(
                          (header, index) => (
                            <th
                              key={index}
                              className="text-left p-3 whitespace-nowrap"
                            >
                              {header}
                            </th>
                          )
                        )}
                      </tr>
                    </thead>

                    <tbody>
                      {uploadRows
                        .slice(1, 11)
                        .map(
                          (
                            row,
                            rowIndex
                          ) => (
                            <tr
                              key={rowIndex}
                              className="border-b border-slate-100"
                            >
                              {uploadRows[0].map(
                                (
                                  _,
                                  columnIndex
                                ) => (
                                  <td
                                    key={
                                      columnIndex
                                    }
                                    className="p-3 whitespace-nowrap"
                                  >
                                    {row[
                                      columnIndex
                                    ] ?? ""}
                                  </td>
                                )
                              )}
                            </tr>
                          )
                        )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        );

      case "sources":
        return (
          <div className="space-y-6">
            <PageHeader
              icon={<Database />}
              title="Data Sources"
              description="Source and provenance information for the accident-zone dataset."
            />

            <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <InfoCard
                title="Primary Sources"
                icon={
                  <Database className="w-5 h-5" />
                }
              >
                <p className="text-sm text-slate-600">
                  Rajya Sabha Unstarred Question No. 2034 (Aug 2025, MoRTH — all 26 AP districts),
                  MoRTH <code>Andhra_Pradesh.pdf</code> (2008–2010), and reported Kakinada/AP
                  junctions geocoded via OpenStreetMap Nominatim.
                </p>
              </InfoCard>

              <InfoCard
                title="Live Routing & Geocoding"
                icon={
                  <FileSpreadsheet className="w-5 h-5" />
                }
              >
                <p className="text-sm text-slate-600">
                  OpenStreetMap Nominatim (geocoding) &amp; OSRM (real road
                  routing and turn-by-turn directions).
                </p>
              </InfoCard>

              <InfoCard
                title="Records Loaded"
                icon={
                  <TableProperties className="w-5 h-5" />
                }
              >
                <p className="text-3xl font-extrabold">
                  {zoneStats
                    ? formatNumber(
                      zoneStats.total_zones
                    )
                    : "—"}
                </p>
              </InfoCard>

              <InfoCard
                title="Coordinates"
                icon={
                  <MapPin className="w-5 h-5" />
                }
              >
                <p className="text-3xl font-extrabold">
                  {zoneStats
                    ? formatNumber(
                      zoneStats.zones_with_coordinates
                    )
                    : "—"}
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  records with coordinates
                </p>
              </InfoCard>
            </section>

            <div className="bg-white rounded-2xl border border-slate-200 p-6">
              <h3 className="text-lg font-bold">
                Data Pipeline
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-5">
                <PipelineStep
                  number="01"
                  title="Official Data"
                  text="Accident information is collected from the source dataset."
                />

                <PipelineStep
                  number="02"
                  title="Pandas"
                  text="Python processes and structures the dataset."
                />

                <PipelineStep
                  number="03"
                  title="FastAPI"
                  text="The backend exposes the processed records."
                />

                <PipelineStep
                  number="04"
                  title="React"
                  text="The frontend displays analysis, maps and safety information."
                />
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5">
              <div className="flex gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />

                <div>
                  <p className="font-bold text-on-safe-container">
                    All-India + Andhra Pradesh &amp; Kakinada Data Active
                  </p>

                  <p className="text-sm text-emerald-900 mt-1">
                    <strong>{zoneStats ? formatNumber(zoneStats.zones_with_coordinates) : "—"}</strong> mapped
                    accident black spots across <strong>{zoneStats?.states_count ?? "—"} Indian states</strong>{" "}
                    (Maharashtra Police 2021–2023, Punjab S.B.S. Nagar NH-344A, NHAI 2025–2026 PDFs across AP, TN, MP,
                    UP, TG, GJ, RJ, HR, MoRTH AP PDF, and verified regional reports), plus all{" "}
                    <strong>{apDistricts?.total_districts ?? 26}</strong> Andhra Pradesh districts (
                    <strong>{apDistricts?.total_blackspots ?? 1247}</strong> official NH black spots; Kakinada:{" "}
                    <strong>{apDistricts?.kakinada_count ?? 34}</strong>).
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <h3 className="font-bold text-lg">
                Official Government Source Links (.gov.in)
              </h3>

              <div className="flex flex-col gap-2">
                <a
                  href="https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/01/202501241645153799.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
                >
                  Maharashtra Police CP/SP Official Black Spot Inventory (2021–2023, PDF — 585 GPS)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://cdn.s3waas.gov.in/s308d98638c6fcd194a4b1e6992063e944/uploads/2019/12/2019122090.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
                >
                  Punjab S.B.S. Nagar NH-344A Official Black Spots (PDF — 25 GPS)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_mis_sep-2026.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"
                >
                  NHAI Official Pan-India Blackspot Rectification Projects (Sep 2026, PDF — AP, TN, MP, GJ, RJ, TG, HR)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_june25.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"
                >
                  NHAI Official NH-216A &amp; NH-16 Blackspot List (Jun 2025, PDF)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://nhai.gov.in/nhai/sites/default/files/mix_file/Balance_for_award_sep-2026.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline"
                >
                  NHAI Balance-for-Award Blackspots (Sep 2026, PDF — J&amp;K, WB, BR, KA, ML, AP)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://www.thehindu.com/news/national/andhra-pradesh/48-accident-prone-black-spots-identified-across-tirupati-district/article70889067.ece"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-rose-700 hover:underline"
                >
                  The Hindu — 48 Black Spots Identified Across Tirupati District
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://www.deccanchronicle.com/southern-states/andhra-pradesh/official-neglect-of-blackspots-on-nh-40-continue-to-claim-lives-1877354"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-rose-700 hover:underline"
                >
                  Deccan Chronicle — NH-40 Black Spots (Nandyal, Allagadda, Kadapa)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://morth.gov.in/backend/documents/uploaded/Tamil_Nadu.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline"
                >
                  MoRTH Official State Black-Spot PDFs (BR, GJ, HR, KA, MP, RJ, TN, UP, WB)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-rose-700 hover:underline"
                >
                  Rajya Sabha UQ 2034 — AP District-Wise NH Black Spots (Aug 2025, PDF)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://morth.gov.in/backend/documents/uploaded/Andhra_Pradesh.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline"
                >
                  MoRTH Andhra Pradesh Black Spots List (2008–2010, PDF)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://www.deccanchronicle.com/southern-states/andhra-pradesh/centre-flags-384-accident-prone-black-corridors-in-ap-eg-leads-with-46-1979251"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline"
                >
                  Deccan Chronicle — 384 AI/e-DAR Flagged Black Corridors in AP (Kakinada: 28)
                  <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href="https://morth.nic.in/road-accident-in-india"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline"
                >
                  MoRTH Road Accidents in India Report
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </div>
          </div>
        );

      case "about":
        return (
          <div className="space-y-6">
            <PageHeader
              icon={<Info />}
              title="About Project"
              description="Accident Zone Reminder is a road-safety system designed to warn drivers when approaching identified accident-prone locations."
            />

            <section className="bg-white rounded-2xl border border-slate-200 p-6">
              <h3 className="text-xl font-bold">
                Problem We Are Addressing
              </h3>

              <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                Accident-prone locations such as sharp
                curves, blind spots, dangerous junctions
                and poorly visible road sections can
                repeatedly experience accidents. This system
                combines accident-zone data with driver
                location to provide an early warning.
              </p>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <InfoCard
                title="Project Objective"
                icon={
                  <Navigation className="w-5 h-5" />
                }
              >
                <ul className="space-y-2 text-sm text-slate-600">
                  <li>• Store accident-prone locations.</li>
                  <li>• Track driver GPS position.</li>
                  <li>• Calculate distance to risk zones.</li>
                  <li>• Provide safety warnings.</li>
                  <li>• Analyse accident data.</li>
                </ul>
              </InfoCard>

              <InfoCard
                title="Technology Stack"
                icon={
                  <Activity className="w-5 h-5" />
                }
              >
                <ul className="space-y-2 text-sm text-slate-600">
                  <li>• React + TypeScript</li>
                  <li>• Vite + Tailwind CSS</li>
                  <li>• Python + FastAPI</li>
                  <li>• Pandas + NumPy</li>
                  <li>• Leaflet / OpenStreetMap</li>
                  <li>• Real-time voice/audio proximity alerts (active)</li>
                  <li>• PostgreSQL / Supabase persistence (schema ready)</li>
                </ul>
              </InfoCard>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 p-6">
              <h3 className="text-xl font-bold">
                System Workflow
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-6">
                <PipelineStep
                  number="01"
                  title="Data Module"
                  text="Load and process accident-zone data."
                />

                <PipelineStep
                  number="02"
                  title="Location Module"
                  text="Capture the driver's current GPS position."
                />

                <PipelineStep
                  number="03"
                  title="Computation Module"
                  text="Calculate distance between driver and risk zones."
                />

                <PipelineStep
                  number="04"
                  title="Alert Module"
                  text="Display a warning when a risk zone is nearby."
                />
              </div>
            </section>

            <section className="bg-slate-950 text-white rounded-2xl p-6">
              <h3 className="text-xl font-bold">
                Future Scope
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4 text-sm text-slate-300">
                <p>• Native Android background tracking</p>
                <p>• Crowd-sourced verified reports</p>
                <p>• Machine-learning risk ranking</p>
                <p>• Expanded state-level GPS datasets</p>
                <p>• Connected Supabase cloud persistence</p>
                <p>• Offline vector map caching</p>
              </div>
            </section>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-on-surface">
      <header className="bg-surface border-b border-border sticky top-0 z-[1100]">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
          <div className="h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center text-white shrink-0">
                <Shield className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <h1 className="font-bold text-base text-on-surface leading-tight truncate">
                  Road Safety
                </h1>

                <p className="text-xs text-on-surface-muted truncate hidden sm:block">
                  All-India + Andhra Pradesh &amp; Kakinada
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleLiveTracking}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition ${
                  isTrackingGps
                    ? "bg-safe border-safe text-white hover:bg-hud-green"
                    : "bg-surface border-border text-on-surface hover:bg-surface-low"
                }`}
                title={isTrackingGps ? "Stop live GPS tracking" : "Start live GPS tracking"}
              >
                <LocateFixed className={`w-3.5 h-3.5 ${isTrackingGps ? "animate-pulse" : "text-primary"}`} />
                <span className="hidden sm:inline">{isTrackingGps ? "Live ON" : "Start Live"}</span>
              </button>

              <button
                type="button"
                onClick={toggleVoiceMuted}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition ${
                  voiceMuted
                    ? "bg-surface-low border-border text-on-surface-muted hover:bg-slate-200"
                    : "bg-safe-container border-emerald-200 text-on-safe-container hover:bg-emerald-100"
                }`}
                title={voiceMuted ? "Unmute voice alerts" : "Mute voice alerts"}
                aria-label={voiceMuted ? "Unmute voice alerts" : "Mute voice alerts"}
              >
                {voiceMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{voiceMuted ? "Muted" : "Voice ON"}</span>
              </button>

              <span
                title={healthInfo ? `Storage: ${healthInfo.storage_mode}` : "API status"}
                className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                  healthStatus === "online"
                    ? "bg-safe-container border-emerald-200 text-on-safe-container"
                    : healthStatus === "offline"
                      ? "bg-danger-container border-red-200 text-on-danger-container"
                      : "bg-caution-container border-amber-200 text-on-caution-container"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    healthStatus === "online"
                      ? "bg-safe-bright animate-pulse"
                      : healthStatus === "offline"
                        ? "bg-danger"
                        : "bg-caution animate-pulse"
                  }`}
                />
                {healthStatus === "online"
                  ? "API ONLINE"
                  : healthStatus === "offline"
                    ? "API OFFLINE"
                    : "CHECKING..."}
              </span>
            </div>
          </div>
        </div>

        {/* Global Live Tracking & Proximity Strip (persists across every page) */}
        {isTrackingGps && (
          <div
            className={`border-t px-4 sm:px-6 py-2 text-xs transition ${
              monitorStatus === "WARNING"
                ? "bg-red-600 text-white border-red-700"
                : monitorStatus === "CAUTION"
                  ? "bg-amber-400 text-slate-950 border-amber-500"
                  : "bg-emerald-700 text-white border-emerald-800"
            }`}
          >
            <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-current animate-ping shrink-0" />
                <span className="font-extrabold uppercase tracking-wide shrink-0">
                  {monitorStatus === "WARNING"
                    ? "WARNING"
                    : monitorStatus === "CAUTION"
                      ? "CAUTION"
                      : "LIVE SAFE"}
                </span>
                <span className="truncate font-medium">
                  {nearestMonitorZone && monitorDistance !== null
                    ? `Nearest: ${textValue(nearestMonitorZone.zone.name, "Accident zone")} (${monitorDistance >= 1000 ? `${(monitorDistance / 1000).toFixed(2)} km` : `${Math.round(monitorDistance)} m`})`
                    : "Waiting for GPS lock..."}
                </span>
                {currentLocation?.speedKmh !== null && currentLocation?.speedKmh !== undefined && (
                  <span className="hidden sm:inline opacity-90 shrink-0">
                    · {Math.round(currentLocation.speedKmh)} km/h
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden md:inline opacity-90">
                  {voiceMuted ? "Voice muted" : "Voice alerts armed"}
                </span>
                <button
                  type="button"
                  onClick={toggleVoiceMuted}
                  className="px-2.5 py-0.5 rounded-full bg-black/15 hover:bg-black/25 font-bold"
                >
                  {voiceMuted ? "Unmute" : "Mute"}
                </button>
                <button
                  type="button"
                  onClick={stopLiveTracking}
                  className="px-2.5 py-0.5 rounded-full bg-black/15 hover:bg-black/25 font-bold"
                >
                  Stop
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      <div className="max-w-[1600px] mx-auto flex">
        <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between border-r border-border bg-surface min-h-[calc(100vh-64px)] p-4">
          <nav className="space-y-1">
            <p className="px-3 pt-1 pb-2 text-[11px] font-bold text-on-surface-muted uppercase tracking-wider">
              Main Menu
            </p>

            {navigation.map((item) => {
              const Icon = item.icon;
              const active =
                activePage === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() =>
                    setActivePage(item.id)
                  }
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition ${active
                      ? "bg-primary-container text-on-primary-container"
                      : "text-on-surface-secondary hover:bg-surface-low hover:text-on-surface"
                    }`}
                >
                  <Icon className="w-5 h-5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Stitch Sidebar Kakinada Priority Focus Card */}
          <div className="bg-danger-container border border-red-200 rounded-xl p-4 space-y-1.5 mt-6">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-kakinada-focus" />
              <span className="text-[11px] font-bold text-on-danger-container uppercase tracking-wide">
                Kakinada Priority Focus
              </span>
            </div>
            <p className="text-xs text-on-surface-secondary leading-relaxed">
              <strong>{apDistricts?.kakinada_count ?? 34}</strong> official NH-16 &amp; NH-216 black spots ·{" "}
              <strong>17</strong> mapped junctions with route &amp; live GPS voice alerts.
            </p>
            <a
              href="https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline pt-0.5"
            >
              Source: RS UQ 2034 PDF ↗
            </a>
          </div>
        </aside>

        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-[1200] bg-white border-t border-slate-200 overflow-x-auto">
          <div className="flex min-w-max p-2 gap-1">
            {navigation
              .slice(0, 5)
              .map((item) => {
                const Icon = item.icon;
                const active =
                  activePage === item.id;

                return (
                  <button
                    key={item.id}
                    onClick={() =>
                      setActivePage(item.id)
                    }
                    className={`flex flex-col items-center gap-1 px-4 py-2 rounded-lg text-xs ${active
                        ? "bg-indigo-600 text-white"
                        : "text-slate-500"
                      }`}
                  >
                    <Icon className="w-5 h-5" />
                    {item.label}
                  </button>
                );
              })}
          </div>
        </div>

        <main className="flex-1 min-w-0">
          <div className="p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8">
            {renderPage()}
          </div>
        </main>
      </div>
    </div>
  );
};

/*
 * COMPONENTS
 */

interface StatCardProps {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  valueClassName?: string;
  sourceLabel?: string;
  sourceUrl?: string;
}

const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  valueClassName = "text-on-surface",
  sourceLabel,
  sourceUrl,
}) => (
  <div className="bg-surface rounded-xl border border-border p-5 shadow-sm flex flex-col justify-between gap-2">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-on-surface-secondary">
          {title}
        </p>

        <p className={`text-2xl font-bold mt-2 tabular-nums ${valueClassName}`}>
          {value}
        </p>

        <p className="text-xs text-on-surface-muted mt-1">
          {subtitle}
        </p>
      </div>

      <div className="w-10 h-10 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
        {icon}
      </div>
    </div>

    {sourceUrl && (
      <a
        href={sourceUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline pt-2 border-t border-border/70"
      >
        Source: {sourceLabel || "Official PDF"} ↗
      </a>
    )}
  </div>
);

interface MonitorInfoCardProps {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
}

const MonitorInfoCard: React.FC<
  MonitorInfoCardProps
> = ({
  title,
  value,
  subtitle,
  icon,
}) => (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide font-semibold text-slate-400">
            {title}
          </p>

          <p className="text-xl font-extrabold mt-2 truncate">
            {value}
          </p>

          <p className="text-xs text-slate-500 mt-1">
            {subtitle}
          </p>
        </div>

        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
          {icon}
        </div>
      </div>
    </div>
  );

interface LocationRowProps {
  label: string;
  value: string;
}

const LocationRow: React.FC<LocationRowProps> = ({
  label,
  value,
}) => (
  <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 last:border-0">
    <span className="text-sm text-slate-500">
      {label}
    </span>

    <span className="text-sm font-bold text-slate-800 text-right">
      {value}
    </span>
  </div>
);

interface AnalysisStatProps {
  title: string;
  value: string;
  icon: React.ReactNode;
}

const AnalysisStat: React.FC<
  AnalysisStatProps
> = ({ title, value, icon }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-5">
    <div className="flex justify-between items-start">
      <div>
        <p className="text-xs uppercase tracking-wide font-semibold text-slate-400">
          {title}
        </p>

        <p className="text-2xl font-extrabold mt-2">
          {value}
        </p>
      </div>

      <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
        {icon}
      </div>
    </div>
  </div>
);

interface ModuleCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}

const ModuleCard: React.FC<
  ModuleCardProps
> = ({
  icon,
  title,
  description,
  onClick,
}) => (
    <button
      onClick={onClick}
      className="text-left bg-white border border-slate-200 rounded-2xl p-6 hover:border-indigo-300 hover:shadow-md transition group"
    >
      <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4 group-hover:bg-indigo-600 group-hover:text-white transition">
        {icon}
      </div>

      <h3 className="font-bold text-lg">
        {title}
      </h3>

      <p className="text-sm text-slate-500 mt-2">
        {description}
      </p>

      <p className="text-sm font-semibold text-indigo-600 mt-4">
        Open module →
      </p>
    </button>
  );

interface PageHeaderProps {
  icon: React.ReactNode;
  title: string;
  description: string;
}

const PageHeader: React.FC<
  PageHeaderProps
> = ({
  icon,
  title,
  description,
}) => (
    <div className="bg-white rounded-2xl border border-slate-200 p-6">
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          {icon}
        </div>

        <div>
          <h2 className="text-2xl font-extrabold">
            {title}
          </h2>

          <p className="text-sm text-slate-500 mt-1">
            {description}
          </p>
        </div>
      </div>
    </div>
  );

interface ChartCardProps {
  title: string;
  description: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}

const ChartCard: React.FC<
  ChartCardProps
> = ({
  title,
  description,
  icon,
  children,
}) => (
    <section className="bg-white rounded-2xl border border-slate-200 p-6">
      <div className="flex items-start gap-3 mb-6">
        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
          {icon}
        </div>

        <div>
          <h3 className="font-bold text-lg">
            {title}
          </h3>

          <p className="text-sm text-slate-500 mt-1">
            {description}
          </p>
        </div>
      </div>

      {children}
    </section>
  );

const EmptyChart: React.FC = () => (
  <div className="py-10 text-center text-slate-400">
    No analysis records available.
  </div>
);

interface InfoCardProps {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}

const InfoCard: React.FC<InfoCardProps> = ({
  title,
  icon,
  children,
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-6">
    <div className="flex items-center gap-3 mb-4">
      <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
        {icon}
      </div>

      <h3 className="font-bold text-lg">
        {title}
      </h3>
    </div>

    {children}
  </div>
);

interface PipelineStepProps {
  number: string;
  title: string;
  text: string;
}

const PipelineStep: React.FC<
  PipelineStepProps
> = ({
  number,
  title,
  text,
}) => (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="text-xs font-bold text-indigo-600">
        {number}
      </div>

      <h4 className="font-bold mt-2">
        {title}
      </h4>

      <p className="text-sm text-slate-500 mt-1">
        {text}
      </p>
    </div>
  );

export default App;
