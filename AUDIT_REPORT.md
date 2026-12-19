# Audit Report — Accidental Zone Reminder

- **Audit Date:** 2026-12-19
- **Repository Inspected:** `https://github.com/durgaprasaddasaradha/Accidental_zone_reminder`
- **Branch / Commit Inspected:** `main` @ `7f5fc07` (`7f5fc077a0fe3c2de4ea0d8c7665049b2b482a67`)
- **Live Deployments Inspected (read-only HTTP checks):**
  - Frontend: `https://accidentalzonereminder-frontend.vercel.app` (HTTP 200)
  - Backend API: `https://accidental-zone-reminder-api.onrender.com` (HTTP 200, running in `IN_MEMORY_FALLBACK` mode, `persistent: false`)

---

## 1. Executive Summary: What Is Real vs. What Is Not

1. **Are the accident data real?** **Partially — one macro-level dataset has real official numbers, while all GPS-mapped accidents and hotspots are synthetic/demo:**
   - **Real official statistics (macro-level, NO GPS coordinates):** `data/raw/accident_zones_2024_normalized.csv` (74 rows) contains aggregate counts that match figures published in India's Ministry of Road Transport and Highways (MoRTH) *Road Accidents in India 2024* report (e.g., Tamil Nadu NH: 20,672 accidents / 6,376 fatalities; UP NH: 17,113 / 9,560; Karnataka NH: 14,208 / 4,278; Delhi MPC: 5,657 / 1,551; Bengaluru MPC: 4,769 / 894; Jabalpur MPC: 3,928 / 589). **However**, these 74 rows are **22 State-level National Highway totals + 52 Million-Plus City (MPC) totals**, NOT individual highway black spots, and **0 out of 74 rows have GPS coordinates**.
   - **Fake / synthetic individual accident records:** `data/raw/india_road_accidents_dummy_100_no_source.csv` (100 rows, `DEMO-0001` to `DEMO-0100`, 2025 timestamps) is **100% synthetic data** (`record_status = SYNTHETIC_DEMO_DATA`, `is_synthetic = true`). The 29 hotspots on the map and the "Individual Accident Records & Hotspot Analytics" dashboard/charts are computed from this synthetic dataset.
   - **Fake / demo GPS monitoring zones:** `data/raw/accident_zones_gps_demo.csv` (5 rows, `DEMO-001` to `DEMO-005`) is **100% demo-only data** (`DEMO ONLY - NOT OFFICIAL COORDINATES`). Every single safety alert and every single map pin (`5` purple demo markers + `29` orange synthetic hotspots = `34` pins) comes from demo or synthetic data.
   - **Zero official black-spot files in `data/official/`:** `data/official/` contains only `README.md`. `MoRTHBlackSpotAdapter.fetch_data()` raises `FileNotFoundError` if invoked.
2. **Is everything in the website real?** **No — several UI status/database indicators and labels were hardcoded or misleading prior to remediation:**
   - The website runs **without a database** (`storage_mode: IN_MEMORY_FALLBACK`, `persistent: false`) both locally and on the deployed Render backend, yet the Dashboard labeled the 74 MoRTH rows as `"Black Spots"` `"From database"` and hardcoded `"SYSTEM ONLINE"` in the header and `"ONLINE / Frontend + API"` on the Dashboard without checking `/api/health`.
   - `ZoneCard.tsx` hardcoded `"Approaching an officially identified accident-prone / black-spot location."` on all 74 macro-level state/city aggregate cards even though they have no coordinates and are not specific black-spot points.
   - `Safety Monitor` hardcoded `"GPS Type: DEMO / Simulated ride data"` even when the user activated real browser geolocation (`Start Ride`).
   - `Upload Dataset` claimed `"Inspect and validate a CSV dataset"` while only parsing the file locally for a 10-row preview with no schema or coordinate validation.

---

## 2. Repository & Architecture Summary

- **Backend:** Python 3.14 / FastAPI (`api/index.py`), Pydantic v2 (`api/schemas/`), pandas + NumPy (`api/services/data_service.py`, `api/services/accident_record_service.py`), Haversine centroid clustering (`api/services/hotspot_service.py`), optional Supabase PostgreSQL client (`api/database/supabase.py`).
- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS + Leaflet (`react-leaflet`) in `frontend/src/`.
- **Persistence:** `supabase_schema.sql` and `supabase_migration_accident_records.sql` define `accident_zones` and `accident_records`, but `.env` is absent locally and Render `/health` confirms `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are not active in production (`IN_MEMORY_FALLBACK`).

---

## 3. Originality & Provenance Observations

- **Project-specific implementation:** `api/index.py`, `api/routes/*.py`, `api/services/*.py`, `api/schemas/*.py`, `frontend/src/App.tsx`, `frontend/src/modules/map/AccidentMap.tsx`, `frontend/src/modules/data/components/ZoneList.tsx`, `LocationTracker.tsx`, `SafetyAlert.tsx`, `supabase_schema.sql`, and `tests/*.py` are tailored to this application. Note: `frontend/src/index.css` contains a comment `/* ── DAE Palette variables ───────────────────────────── */` and `DEPLOYMENT.md` references `"DAE PROJECT"`, indicating internal project naming (`DAE`).
- **Framework/tool-generated:** `frontend/package-lock.json`, `vite.config.ts`, `tsconfig.json`, `postcss.config.js`, `tailwind.config.js`, `.gitignore` follow standard Vite/React/Tailwind/Python scaffolding.
- **Third-party dependencies:** FastAPI, Uvicorn, Pydantic, pandas, NumPy, supabase-py, httpx, pytest (backend); React, Leaflet, react-leaflet, lucide-react, Tailwind CSS, TypeScript, Vite (frontend), plus OpenStreetMap tile layer in `AccidentMap.tsx`.
- **Unused/remnant starter artifacts:**
  - `frontend/src/modules/computation/DistanceCalculator.ts` (never imported; `App.tsx` and `AccidentMap.tsx` duplicate Haversine inline, while `ZoneList.tsx` uses `distance.ts`).
  - `api/models/zone.py` and `api/models/accident_record.py` (dataclasses not imported by routes/services).
  - Empty `.gitkeep` folders (`frontend/src/components/`, `hooks/`, `pages/`, `services/`, `types/`, `utils/`, `modules/data/utils/`, `data/processed/`).
  - `data/raw/accident_zones_demo.csv` (Phase 1 demo CSV, not loaded by `api/index.py` startup).
- **Limitation:** External plagiarism comparison against an external source corpus was not performed.

---

## 4. Inventory of Data Sources & Classifications

| Dataset / Source | Location | Records | Classification | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| MoRTH 2024 State NH & MPC Summaries | `data/raw/accident_zones_2024_normalized.csv` → `/api/zones` | 74 | **STATIC-REFERENCE** (with misleading UI framing as "Black Spots") | Accident/fatality numbers verified via search against MoRTH *Road Accidents in India 2024*; 0 GPS coords; `source_url` blank; `road_type="National Highway"` applied even to Table 6.2 city totals; summing mixes Table 2.6 + Table 6.2 |
| Synthetic 100 Accident Records | `data/raw/india_road_accidents_dummy_100_no_source.csv` → `/api/accidents`, `/api/accidents/hotspots`, `/api/accidents/stats` | 100 | **DEMO/TEST ONLY** (labelled `SYNTHETIC_DEMO_DATA`) | `DEMO-0001`..`DEMO-0100`, 2025 dates, `is_synthetic=true` |
| Demo GPS Zones | `data/raw/accident_zones_gps_demo.csv` → `/api/demo-zones` | 5 | **DEMO/TEST ONLY** | `DEMO-001`..`DEMO-005`, `"DEMO ONLY - NOT OFFICIAL COORDINATES"` |
| Phase 1 Demo Black Spots CSV | `data/raw/accident_zones_demo.csv` | 8 | **DEMO/TEST ONLY** (unused at runtime) | Not loaded in `api/index.py` lifespan |
| Official Black Spot Directory | `data/official/` | 0 CSVs | **STALE/UNVERIFIED** (empty) | Only `README.md` exists; `MoRTHBlackSpotAdapter.fetch_data()` raises `FileNotFoundError` |
| Browser Geolocation (`Start Ride`) | `LocationTracker.tsx` | Live | **LIVE-VERIFIED** (client API) | Uses `navigator.geolocation.watchPosition` when granted |
| Demo Ride Simulator (`Start Demo Ride`) | `LocationTracker.tsx` | Simulated | **DEMO/TEST ONLY** | Interpolates 30 steps from `(28.4730, 77.0266)` to `(28.4595, 77.0266)` |
| Backend Health / System Status (Pre-fix) | `App.tsx` header & Dashboard | Hardcoded | **HARDCODED-AS-REAL** | Hardcoded `"SYSTEM ONLINE"` & `"From database"` without calling `/api/health` |

---

## 5. Identified Fake, Hardcoded, Misleading, or Broken Data Paths

### Critical
1. **No persistent database active (`IN_MEMORY_FALLBACK`) despite `"From database"` UI claim & PostgreSQL schema incompatibilities:**
   - **Files:** `api/database/supabase.py`, `supabase_schema.sql`, `api/services/data_service.py`, `frontend/src/App.tsx`.
   - **Evidence:** Live Render `/health` returns `{"storage_mode":"IN_MEMORY_FALLBACK","persistent":false,"fallback_zone_count":74,"fallback_accident_record_count":100}`. In `supabase_schema.sql`, `black_spot_code` lacked a `UNIQUE` constraint required by `DataService.import_records()`'s `upsert(..., on_conflict="black_spot_code")`, and `accident_zones_2024_normalized.csv` stores bare year `"2024"` in `source_date`, `data_period_start`, `data_period_end` against PostgreSQL `DATE` columns.

### High
2. **Hardcoded `"SYSTEM ONLINE"` and `"ONLINE / Frontend + API"` status:**
   - **File:** `frontend/src/App.tsx` (header badge & Dashboard `StatCard`).
   - **Evidence:** Rendered `"ONLINE"` unconditionally without any `/api/health` request.
3. **Misleading `"Black Spots"` & `"Approaching an officially identified accident-prone / black-spot location."` labels on macro-level aggregate rows:**
   - **Files:** `frontend/src/App.tsx` (Dashboard), `frontend/src/modules/data/components/ZoneCard.tsx` (line 42).
   - **Evidence:** The 74 rows in `accident_zones_2024_normalized.csv` are 22 State NH totals and 52 Million-Plus City totals (`0` GPS coordinates), not specific black-spot coordinates.
4. **Hardcoded `"GPS Type: DEMO"` even during live browser GPS tracking:**
   - **Files:** `frontend/src/App.tsx` (`MonitorInfoCard`), `frontend/src/modules/location/LocationTracker.tsx`.
   - **Evidence:** `LocationTracker` did not propagate `isDemo` on `LocationData`, and `App.tsx` hardcoded `value="DEMO"`.
5. **All map markers and proximity warnings rely exclusively on synthetic/demo data:**
   - **Files:** `frontend/src/modules/map/AccidentMap.tsx`, `frontend/src/modules/data/components/ZoneList.tsx`.
   - **Evidence:** `zones_with_coordinates == 0` for the 74 official rows; all 34 map pins (`5` purple demo GPS + `29` orange synthetic hotspots) and all Safety Monitor alerts use synthetic/demo coordinates.

### Medium
6. **Aggregate double-counting & `limit: 100` inconsistency on `Data Analysis` page:**
   - **Files:** `frontend/src/App.tsx` (`loadAnalysisData`), `data/raw/accident_zones_2024_normalized.csv`.
   - **Evidence:** `total_accidents` (`231,884`) and `total_fatalities` (`81,407`) sum across both State NH rows (Table 2.6) and Million-Plus City rows (Table 6.2), overlapping urban NH corridors; `loadAnalysisData` used `limit: 100` vs `limit: 500` in `AccidentMap.tsx`.
7. **`Upload Dataset` page performs preview only without schema/coordinate validation:**
   - **File:** `frontend/src/App.tsx` (`case "upload"`).
   - **Evidence:** Description promised `"Inspect and validate a CSV dataset"`, but `onChange` only checked `.csv` extension and non-empty text.

### Low
8. **Dead/duplicate code:** `frontend/src/modules/computation/DistanceCalculator.ts`, `api/models/zone.py`, `api/models/accident_record.py`, and duplicate Haversine functions in `App.tsx` and `AccidentMap.tsx`.
9. **Unverified external URL:** `data/raw/accident_zones_2024_normalized.csv` leaves `source_url` blank for all 74 rows; `chainage_km` stores text descriptions (`"High-Density Corridors"`) rather than km markers.

---

## 6. Post-Audit Status Note (2026-12-19)

The baseline audit above documents upstream commit `7f5fc07` (which is still what the live Vercel/Render URLs serve because deployment credentials/repo push access are unavailable). Locally in this workspace, all remediations, removal of synthetic auto-loading, Google Maps-style live OSRM/Nominatim routing, and the **Andhra Pradesh & Kakinada** data focus (`1,247` official NH black spots across 26 AP districts, `34` in Kakinada, `34/37` Nominatim-geocoded junctions) are complete — see `REMEDIATION_REPORT.md`, `DATA_PROVENANCE.md`, and `VERIFICATION_RESULTS.md`.
