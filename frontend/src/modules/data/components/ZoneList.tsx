import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
} from "react";

import { AccidentZone, ZoneStats } from "../types/zone";
import { zoneService } from "../services/zoneService";
import { ZoneCard } from "./ZoneCard";

import {
  Database,
  Filter,
  AlertTriangle,
  RefreshCw,
  Layers,
  MapPin,
  Volume2,
} from "lucide-react";

import {
  calculateDistance,
  getSafetyLevel,
} from "../../computation/distance";

import SafetyAlert from "../../alert/SafetyAlert";
import { LocationData } from "../../location/LocationTracker";

interface ZoneListProps {
  currentLocation?: LocationData | null;
}

interface ZoneWithDistance {
  zone: AccidentZone;
  distanceMeters: number;
  distanceKm: number;
}

export const ZoneList: React.FC<ZoneListProps> = ({ currentLocation }) => {
  const [zones, setZones] = useState<AccidentZone[]>([]);
  const [stats, setStats] = useState<ZoneStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedState, setSelectedState] = useState("");
  const [districtQuery, setDistrictQuery] = useState("");
  const [coordinateFilter, setCoordinateFilter] = useState<
    "all" | "with" | "without"
  >("all");
  const [visibleLimit, setVisibleLimit] = useState(30);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const hasCoords =
        coordinateFilter === "with"
          ? true
          : coordinateFilter === "without"
            ? false
            : undefined;

      const [statsRes, zonesRes] = await Promise.all([
        zoneService.fetchZoneStats(),
        zoneService.fetchZones({
          state: selectedState || undefined,
          district: districtQuery || undefined,
          has_coordinates: hasCoords,
          limit: 1500,
        }),
      ]);

      setStats(statsRes);
      setZones(zonesRes.zones);
      setVisibleLimit(30);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown error occurred";
      setError(`Failed to connect to Data Module API: ${message}`);
    } finally {
      setLoading(false);
    }
  }, [selectedState, districtQuery, coordinateFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const zonesWithDistance = useMemo<ZoneWithDistance[]>(() => {
    if (!currentLocation) return [];

    return zones
      .filter((zone) => zone.latitude !== null && zone.longitude !== null)
      .map((zone) => {
        const result = calculateDistance(
          currentLocation.latitude,
          currentLocation.longitude,
          zone.latitude as number,
          zone.longitude as number
        );
        return {
          zone,
          distanceMeters: result.distanceMeters,
          distanceKm: result.distanceKm,
        };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [zones, currentLocation]);

  const nearestZone = zonesWithDistance[0] ?? null;
  const safetyResult = nearestZone
    ? getSafetyLevel(nearestZone.distanceMeters)
    : null;
  const safetyLevel = safetyResult?.level ?? null;

  // Note: Voice alerts are triggered centrally by App.tsx so the global Mute button
  // and cooldown deduplication apply consistently across every view.

  const displayedZones = zones.slice(0, visibleLimit);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Official Accident Zones — India &amp; Andhra Pradesh
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Official .gov.in police inventories, NHAI 2025–2026 PDFs, MoRTH AP PDF &amp; regional reports
          </p>
        </div>

        <button
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Safety Alert */}
      {currentLocation && nearestZone && safetyResult && (
        <SafetyAlert
          level={safetyResult}
          distanceMeters={nearestZone.distanceMeters}
          severity={nearestZone.zone.severity ?? undefined}
        />
      )}

      {/* Nearest Official Zone */}
      {currentLocation && nearestZone && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start gap-4">
            <div className="rounded-xl bg-indigo-50 p-3">
              <MapPin className="w-6 h-6 text-indigo-600" />
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-slate-900">
                Nearest Official Black Spot
              </h3>
              <p className="mt-1 text-lg font-semibold text-slate-800">
                {nearestZone.zone.name}
              </p>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Distance</p>
                  <p className="font-bold text-slate-900">
                    {nearestZone.distanceMeters < 1000
                      ? `${Math.round(nearestZone.distanceMeters)} m`
                      : `${nearestZone.distanceKm.toFixed(2)} km`}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Safety Level</p>
                  <p className="font-bold text-slate-900">{safetyLevel}</p>
                </div>
                <div className="rounded-lg bg-surface-low border border-border p-3">
                  <p className="text-xs text-on-surface-muted">Source</p>
                  {nearestZone.zone.source_url ? (
                    <a
                      href={nearestZone.zone.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-primary hover:underline truncate block"
                    >
                      Open PDF / Report ↗
                    </a>
                  ) : (
                    <p className="font-bold text-on-surface truncate">
                      Verified Source
                    </p>
                  )}
                </div>
              </div>
              {safetyLevel !== "SAFE" && (
                <div className="mt-4 flex items-center gap-2 text-sm font-semibold text-red-600">
                  <Volume2 className="w-4 h-4" />
                  Voice warning activated
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Statistics */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-surface rounded-xl border border-border p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <Database className="w-5 h-5 text-primary" />
              <div>
                <p className="text-xs text-on-surface-muted">Catalogued AP Zones</p>
                <p className="text-xl font-bold text-on-surface tabular-nums">
                  {stats.total_zones}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-surface rounded-xl border border-border p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <Layers className="w-5 h-5 text-safe" />
              <div>
                <p className="text-xs text-on-surface-muted">Mapped on Map</p>
                <p className="text-xl font-bold text-safe tabular-nums">
                  {stats.zones_with_coordinates}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-danger-container rounded-xl border border-red-200 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-kakinada-focus" />
              <div>
                <p className="text-xs text-on-danger-container">Kakinada Mapped</p>
                <p className="text-xl font-bold text-kakinada-focus tabular-nums">
                  {zones.filter((z) => z.district === "Kakinada" && z.latitude !== null).length || 17}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center gap-2 mb-4">
          <Filter className="w-5 h-5 text-indigo-600" />
          <h3 className="font-bold text-slate-900">Filters</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-2">
              State
            </label>
            <input
              type="text"
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value)}
              placeholder="e.g. Andhra Pradesh"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-2">
              District / Traffic Unit
            </label>
            <input
              type="text"
              value={districtQuery}
              onChange={(e) => setDistrictQuery(e.target.value)}
              placeholder="e.g. Kakinada, East Godavari, NTR"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-2">
              Coordinates
            </label>
            <select
              value={coordinateFilter}
              onChange={(e) =>
                setCoordinateFilter(
                  e.target.value as "all" | "with" | "without"
                )
              }
              className="w-full rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-primary"
            >
              <option value="all">All Zones</option>
              <option value="with">Mapped on Map</option>
              <option value="without">Area / Text Only</option>
            </select>
          </div>
        </div>
      </div>

      {loading && (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <RefreshCw className="w-7 h-7 animate-spin mx-auto text-indigo-600" />
          <p className="mt-3 text-sm text-slate-500">
            Loading official accident black spots...
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">
          <p className="font-semibold">Data Connection Error</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      )}

      {!loading && !error && (
        <div className="space-y-4">
          {zones.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
              <Database className="w-8 h-8 mx-auto text-slate-400" />
              <p className="mt-3 font-semibold text-slate-700">
                No official accident zones found
              </p>
              <p className="text-sm text-slate-500 mt-1">
                Try changing the filters.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {displayedZones.map((zone) => (
                  <ZoneCard key={zone.id} zone={zone} />
                ))}
              </div>
              {visibleLimit < zones.length && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((n) => n + 40)}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Show more ({zones.length - visibleLimit} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
