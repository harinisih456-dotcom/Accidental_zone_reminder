import {
  Volume2,
  VolumeX,
  LocateFixed,
  Square,
  BellRing,
  Navigation,
  Gauge,
} from "lucide-react";

export interface LocationData {
  latitude: number;
  longitude: number;
  accuracy: number;
  speedKmh?: number | null;
  heading?: number | null;
  timestamp?: number;
  isDemo?: boolean;
}

interface LocationTrackerProps {
  currentLocation: LocationData | null;
  isTracking: boolean;
  error: string | null;
  voiceMuted: boolean;
  voiceStatus?: string | null;
  warningRadiusM: number;
  cautionRadiusM: number;
  onStartTracking: () => void;
  onStopTracking: () => void;
  onToggleMute: () => void;
  onTestVoice: () => void;
  onChangeAlertRadii: (warningM: number, cautionM: number) => void;
  onOpenRouteSimulator?: () => void;
}

export default function LocationTracker({
  currentLocation,
  isTracking,
  error,
  voiceMuted,
  voiceStatus,
  warningRadiusM,
  cautionRadiusM,
  onStartTracking,
  onStopTracking,
  onToggleMute,
  onTestVoice,
  onChangeAlertRadii,
  onOpenRouteSimulator,
}: LocationTrackerProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-sm">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <LocateFixed className="w-5 h-5 text-blue-600" />
            Live GPS Tracking &amp; Voice Alerts
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Tracks your real movement continuously across all tabs and speaks a warning whenever you approach a mapped accident-prone region.
          </p>
        </div>

        {/* Voice Mute Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold border transition ${
              voiceMuted
                ? "bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200"
                : "bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100"
            }`}
            title={voiceMuted ? "Unmute voice alerts" : "Mute voice alerts"}
          >
            {voiceMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            {voiceMuted ? "Voice Muted" : "Voice Alerts ON"}
          </button>

          <button
            type="button"
            onClick={onTestVoice}
            disabled={voiceMuted}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition"
            title={voiceMuted ? "Unmute first to test voice" : "Play a sample voice alert"}
          >
            <BellRing className="w-4 h-4" />
            Test Voice
          </button>
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="flex flex-wrap items-center gap-3">
        {!isTracking ? (
          <button
            type="button"
            onClick={onStartTracking}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-3 bg-[#1a73e8] text-white text-sm font-bold hover:bg-[#1557b0] shadow-sm transition"
          >
            <LocateFixed className="w-4 h-4" />
            Start Live Tracking
          </button>
        ) : (
          <button
            type="button"
            onClick={onStopTracking}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-3 bg-red-600 text-white text-sm font-bold hover:bg-red-700 shadow-sm transition"
          >
            <Square className="w-4 h-4 fill-current" />
            Stop Live Tracking
          </button>
        )}

        <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
          <span className="font-semibold">Alert Range:</span>
          <select
            value={`${warningRadiusM}:${cautionRadiusM}`}
            onChange={(e) => {
              const [w, c] = e.target.value.split(":").map(Number);
              onChangeAlertRadii(w, c);
            }}
            className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer"
          >
            <option value="250:500">Warning 250 m / Caution 500 m</option>
            <option value="500:1000">Warning 500 m / Caution 1 km</option>
            <option value="1000:2000">Warning 1 km / Caution 2 km</option>
            <option value="2000:5000">Warning 2 km / Caution 5 km</option>
          </select>
        </div>

        {onOpenRouteSimulator && (
          <button
            type="button"
            onClick={onOpenRouteSimulator}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 bg-indigo-50 text-indigo-700 border border-indigo-200 text-sm font-semibold hover:bg-indigo-100 transition"
          >
            <Navigation className="w-4 h-4" />
            Open Map &amp; Follow Live →
          </button>
        )}
      </div>

      {/* Live Tracking Status Banner */}
      {isTracking && (
        <div className="rounded-xl bg-green-50 border border-green-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-3 h-3 rounded-full bg-green-500 animate-pulse" />
            <div>
              <p className="font-bold text-green-800 text-sm">
                Live GPS Tracking Active (Continues Across All Pages)
              </p>
              <p className="text-xs text-green-700">
                {voiceMuted
                  ? "Visual alerts active — voice is currently muted."
                  : `Audio + voice alerts armed for Caution (≤ ${cautionRadiusM >= 1000 ? `${cautionRadiusM / 1000} km` : `${cautionRadiusM} m`}) and Warning (≤ ${warningRadiusM >= 1000 ? `${warningRadiusM / 1000} km` : `${warningRadiusM} m`}).`}
              </p>
            </div>
          </div>
          {currentLocation?.timestamp && (
            <span className="text-[11px] font-medium text-green-700">
              Updated {new Date(currentLocation.timestamp).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {/* Live Telemetry */}
      {currentLocation && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <p className="text-[11px] uppercase font-semibold text-slate-400">Latitude</p>
            <p className="font-mono font-bold text-slate-900 mt-0.5">
              {currentLocation.latitude.toFixed(6)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <p className="text-[11px] uppercase font-semibold text-slate-400">Longitude</p>
            <p className="font-mono font-bold text-slate-900 mt-0.5">
              {currentLocation.longitude.toFixed(6)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <p className="text-[11px] uppercase font-semibold text-slate-400">GPS Accuracy</p>
            <p className="font-bold text-slate-900 mt-0.5">
              ±{Math.round(currentLocation.accuracy)} m
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <p className="text-[11px] uppercase font-semibold text-slate-400 flex items-center gap-1">
              <Gauge className="w-3 h-3" />
              Speed
            </p>
            <p className="font-bold text-slate-900 mt-0.5">
              {currentLocation.speedKmh !== null && currentLocation.speedKmh !== undefined
                ? `${Math.round(currentLocation.speedKmh)} km/h`
                : "Stationary / N/A"}
            </p>
          </div>
        </div>
      )}

      {voiceStatus && (
        <div className="rounded-xl bg-primary-container border border-blue-200 px-4 py-2.5 text-xs font-semibold text-on-primary-container">
          Voice Status: {voiceStatus}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700 font-medium">
          {error}
        </div>
      )}
    </div>
  );
}
