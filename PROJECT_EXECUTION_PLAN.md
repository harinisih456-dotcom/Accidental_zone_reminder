# Project Execution Plan & Mandatory Rules — Accidental Zone Reminder

**Created:** 2026-12-19  
**Purpose:** Enforce every user and engineering instruction before modifying code, record skills/tool acquisition status (including blockers), and define the verified real-data, route-simulation, and verification plan.

---

## 1. Mandatory Guardrails (Must Follow at Every Step)

1. **Zero Fake Files & Zero Hardcoded/Fabricated Data:**
   - NEVER fabricate coordinates, accident counts, fatalities, routes, ETA values, or API responses.
   - Remove or isolate any misleading dummy/fake data from real production workflows (only verified official datasets are placed in `data/official/` and served as official black spots; synthetic/demo CSVs must not masquerade as real data or pollute official endpoints).
   - If a record in an official government PDF has a missing or corrupted/out-of-bounds coordinate (e.g., swapped lat/lon or typo outside India), reset its coordinates to `NULL` and log the validation issue rather than guessing.
2. **Real Routing, Real Geocoding, Real Corridor Detection:**
   - Do NOT hardcode fake straight-line routes or fake street directions.
   - Use real road routing via **OSRM** (`https://router.project-osrm.org/route/v1/driving/...`) and real geocoding via **OpenStreetMap Nominatim** (`https://nominatim.openstreetmap.org/search`) — proxied cleanly through the FastAPI backend (`/api/routing/...`) so CORS/User-Agent headers and validation are handled properly and cleanly.
   - Compute real distance from every real black spot / accident zone to the **entire route polyline** (point-to-segment Haversine/geodesic distance along the road geometry), highlighting accident-prone regions near the route (`<= configurable corridor buffer`, e.g., 500 m / 1 km) both before departure and dynamically ahead of the vehicle during simulation!
3. **Google Maps-Style Directions & Route Simulation UX:**
   - Show the **Start point** (user's live GPS location or selected origin), **Destination point** (chosen/searched area), and the **actual road route** between them.
   - Render Google Maps-style visuals and controls:
     - Top floating dark/crisp turn-by-turn navigation banner during simulation (current maneuver icon + instruction + distance to next turn).
     - Floating Google Maps-style route planner panel (Origin, Destination search with real Nominatim suggestions, Swap button, Drive/Simulate controls, Route summary: total duration, total distance, count of accident-prone zones along route).
     - Google Maps-style route polyline (`#4285F4` core + `#1967D2` outer casing), distinct Start marker (`A` / green pulse dot), Destination marker (`B` / red pin), and simulated vehicle marker tracking smoothly along the real road coordinates with heading rotation.
     - Accident-prone zones near the route highlighted clearly with severity badges, warning radius circles, distance from route, and live audio/visual warning when the simulated vehicle enters proximity.
     - Collapsible turn-by-turn directions list matching Google Maps step breakdown.
4. **Preserve Provenance & Keep Reports Accurate:**
   - Every real record ingested into `data/official/` must preserve its official `source`, `source_url`, `source_date`, `data_period_start`, `data_period_end`, `location_source="OFFICIAL"`, and `location_accuracy`.
   - Maintain `AUDIT_REPORT.md`, `REMEDIATION_REPORT.md`, `DATA_PROVENANCE.md`, and `VERIFICATION_RESULTS.md`.

---

## 2. Required Skills & Tooling Audit (Acquired vs. Unavailable)

| Skill / Tool | Purpose | Status | Reason / Fallback |
| :--- | :--- | :--- | :--- |
| **Python PDF parsing (`pymupdf`, `pdfplumber`)** | Extract structured official black-spot tables from `.gov.in` PDFs | **Acquired (Installed)** | Verified `PyMuPDF` (`fitz`) and `pdfplumber` installed in Python 3.14. |
| **Open Government Data (`.gov.in` S3WaaS)** | Real official India black-spot records with Latitude & Longitude | **Acquired (Live Verified)** | Verified direct HTTP access to `cdnbbsr.s3waas.gov.in` (Maharashtra 2021–2023 CP/SP Black Spot PDF, 18 pages, 45 districts/units) and `cdn.s3waas.gov.in` (Punjab SBS Nagar NH-344A PDF). Also keeping MoRTH 2024 state/MPC macro dataset (`accident_zones_2024_normalized.csv`). |
| **OSRM + OpenStreetMap Nominatim** | Real road routing, turn-by-turn directions, and destination geocoding | **Acquired (Live Verified)** | Tested `router.project-osrm.org` HTTP 200 with GeoJSON geometry and turn-by-turn `steps=true`. |
| **`modern-web-guidance` skill** | Web UI guidance CLI | **Unable to Acquire (Blocked)** | `npx modern-web-guidance@latest` fails because it requires **Node.js >= 22.0.0** while local environment has **Node v20.18.0**. |
| **`google-maps-platform` skill** | Official Google Maps JS SDK & Routes API | **Unable to Use Live (Missing API Key)** | Skill is installed, but requires user-supplied `GOOGLE_MAPS_API_KEY` + Google Cloud billing / Demo Key sign-in. Using Leaflet + OpenStreetMap + OSRM + Nominatim styled like Google Maps instead (zero API key required, no fake keys). |
| **Vercel Plugin / Render CLI / Repo Push Access** | Publish final updated code to live URL (`durgaprasaddasaradha` Vercel/Render) | **Unable to Acquire (Blocked)** | `vercel` and `render` CLIs are not installed; Vercel Marketplace plugin is not installed; no Vercel/Render/Supabase tokens exist in environment; current CLI login has read-only access to the upstream repo. Will build, test, and verify locally and clearly report the publishing blocker. |

---

## 3. Execution Plan

### Phase 1 — Real Official Dataset Ingestion (`data/official/`)
1. Write a deterministic, reproducible ingestion script (`scripts/build_official_datasets.py`) that:
   - Downloads (or reads cached official) `.gov.in` black-spot PDFs:
     - **Maharashtra Police CP/SP Unit Black Spot Year 2021–2023** (`https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/01/202501241645153799.pdf`, uploaded Jan 2025).
     - **SBS Nagar (Punjab) NH-344A Black Spots** (`https://cdn.s3waas.gov.in/s308d98638c6fcd194a4b1e6992063e944/uploads/2019/12/2019122090.pdf`).
   - Parses every table row cleanly using `pdfplumber`, normalizes highway/road names, accident totals, fatality totals, chainages, police stations, and GPS coordinates.
   - Strictly validates coordinates (handles `19.900874N` / `75.262157E` suffixes, detects swapped lat/lon like `75.74169, 18.86808`, rejects corrupted coordinates outside the state's geographic bounding box by setting them to `NULL` with a logged anomaly — **never fabricating coordinates**).
   - Writes `data/official/india_official_black_spots.csv` with full source URL, source date (`2025-01-24` / `2019-12-20`), study period (`2021-01-01`..`2023-12-31` / `2016-01-01`..`2018-12-31`), `location_source=OFFICIAL`, `location_accuracy=EXACT`.
2. Update backend startup (`api/index.py`) & `MoRTHBlackSpotAdapter` so `/api/zones` serves **verified real official black spots with GPS coordinates** from `data/official/` (plus the MoRTH 2024 macro summaries clearly separated or tagged by granularity so statistics are never distorted), and remove reliance on fake/dummy accident data on the main map & monitor!
   - Specifically: do NOT load `india_road_accidents_dummy_100_no_source.csv` or `accident_zones_gps_demo.csv` as live/default map pins when real official GPS black spots are loaded! (Keep `/api/demo-zones` and dummy CSV strictly isolated or optional if explicitly requested for unit tests, and ensure the website shows **real official black spots** with real GPS coordinates!).

### Phase 2 — Backend Routing & Corridor Analysis API (`api/routes/routing.py`)
1. Add backend endpoints (using `httpx` to real external OpenStreetMap services, returning honest `503` if upstream is unreachable — never fabricating routes):
   - `GET /api/routing/geocode?q=...` → queries Nominatim (`nominatim.openstreetmap.org/search`, `countrycodes=in`) to resolve real Indian cities, landmarks, highways, and addresses.
   - `GET /api/routing/route?start_lat=...&start_lon=...&end_lat=...&end_lon=...` → queries OSRM (`router.project-osrm.org/route/v1/driving/...?overview=full&geometries=geojson&steps=true`) and computes **real perpendicular distance from each official black spot to the route polyline**, returning:
     - `geometry` (GeoJSON LineString coordinates)
     - `distance_meters`, `duration_seconds`
     - `steps` (Google-Maps-style maneuver type, modifier, street name, instruction, distance, duration, location)
     - `nearby_zones` (official black spots within `corridor_meters`, e.g. 500 m–2000 m, sorted by distance along route, with `distance_from_route_m` and `route_progress_m`!)

### Phase 3 — Google Maps-Style Route Simulation & Improved Website UI
1. Upgrade **Accident Map & Route Simulator** (`AccidentMap.tsx` + dedicated `RouteSimulatorPanel` / navigation HUD) so:
   - User can click **"Use My Current Location"** (real browser GPS) or search/pick any **Start** point and **Destination** area (real Nominatim autocomplete, plus quick preset real corridors in Maharashtra/Punjab where official black spots lie on the highway, e.g., Pune → Mumbai Expressway / NH-48, Nashik → Shirdi / Sinnar, Mumbai → Thane, Nawanshahr → Behram NH-344A!).
   - Map renders **Google Maps-style**:
     - Start point marker (green circle/A), Destination marker (red pin/B).
     - Double-layered Google Maps blue route line (`#1967D2` border + `#4285F4` inner stroke) + subtle shadowed alternative/corridor glow.
     - Highlighted accident-prone black spots **along/near the route** with pulsing red/amber warning rings, showing exact accident & fatality history (2021–2023 official police records) and distance from route.
     - **Turn-by-turn Google Maps-style Navigation Banner** at the top of the map (`#0F9D58` / `#137333` Google Navigation green header with maneuver arrow SVG, distance to next turn, street name, ETA, remaining distance, remaining time) + expandable step-by-step directions drawer!
     - **Live Simulation Mode**: Smoothly animates a directional navigation puck along the actual OSRM road polyline coordinates (with play/pause, speed `1x/2x/5x`, progress scrubber, auto-follow camera, live proximity audio/visual warning when entering an official black spot's warning radius along the route!).
2. Improve **Dashboard, Safety Monitor, Data Analysis, & Data Sources**:
   - Clearly separate **Official GPS Black Spots** (point-level, with coordinates, used for map & routing!) from **MoRTH 2024 Macro Summaries** (state/city totals without coordinates) so totals are accurate and never double-counted or mixed.
   - Remove synthetic dummy accident pins from default production views so **every pin and statistic shown on the website comes from verified official government sources**.

### Phase 4 — Verification & Deployment Check
1. Run `python -m pytest tests/ -v`, `cd frontend && npm.cmd run build`, and live end-to-end API/UI verification.
2. Update `AUDIT_REPORT.md`, `REMEDIATION_REPORT.md`, `DATA_PROVENANCE.md`, and `VERIFICATION_RESULTS.md`.
3. Report exact publishing status honestly: since `vercel`/`render` credentials and `durgaprasaddasaradha` repo push permissions are not available, provide exact instructions/PR-ready workspace and ask if the user wants us to deploy to a fork or provide their deployment tokens.

---

## 4. Andhra Pradesh & Kakinada Focus Pivot (2026-12-19)

Per user direction (*"Focus the map more on andhra pradesh leave the rest of the map for now, locate all the accident region in andhra pradesh, especially in kaakinada region"*):
- Default backend startup (`api/index.py`) now loads `data/official/andhra_pradesh_accident_zones.csv` (`37` AP/Kakinada records; `34` Nominatim-geocoded inside AP; `3` unresolved left `NULL`/`UNKNOWN`).
- New endpoint `GET /api/zones/ap-districts` exposes all **26 Andhra Pradesh districts** verbatim from **Rajya Sabha Unstarred Question No. 2034 (06/08/2025, `sansad.in`)** (`1,247` total NH black spots; **Kakinada: `34`**; East Godavari: `109`; NTR: `197`; Visakhapatnam: `131`).
- Default map centers on **Andhra Pradesh / Kakinada** (`[16.95, 82.0]`, zoom `9`) with 1-click focus buttons (`Focus Kakinada`, `Rajahmundry / E. Godavari`, `Visakhapatnam`, `Vijayawada (NTR)`, `All Andhra Pradesh`), 26 toggleable district region circles, and **6 real AP/Kakinada highway corridor presets**.
- `data/official/india_official_black_spots.csv` (Maharashtra & Punjab `.gov.in` dataset) remains intact on disk and tested by `pytest`, but is **not** mixed into the default AP view.

---

## 5. All-India Expansion, Stitch UI Fusion & Voice Alert Fix (2026-12-19)

Per subsequent user requests:
- **Unified All-India + AP/Kakinada Dataset (`data/official/all_india_accident_zones.csv`):** Merged AP/Kakinada (`84` rows, `70` mapped), Maharashtra & Punjab `.gov.in` PDFs (`802` raw / `610` raw GPS), and pan-India NHAI 2025–2026 PDFs (`35` extracted, `25` geocoded) into **`921` unique served records** (`705` mapped GPS across `10` states; `11` states total including `1` unmapped Karnataka row; **`8,242` accidents**, **`5,350` fatalities**, **`559` high-risk zones**). Fixed `DataService` dedup bug so distinct official IDs (`PB-SBS-1618-003` & `PB-SBS-1618-004`) are both preserved.
- **Routing Resilience Fix:** Added retry with backoff + `routing.openstreetmap.de` secondary real OSRM mirror in `api/routes/routing.py`, plus clean JSON error parsing in `routingService.ts` (verified live HTTP `200` on `Kakinada → Rajanagaram`, `Pune → Mumbai`, and `Banga → Nawanshahr`).
- **Backend Fix:** Resolved `NaN` → Pydantic `str` HTTP `500` regression in `api/services/data_service.py` for `/api/zones?limit=1500`.
- **Stitch UI Fusion:** Applied uploaded Stitch design tokens (`Inter` + `Source Code Pro`, Google Blue `#1A73E8`, HUD Green `#0F9D58`, Danger `#DC2626`, Kakinada Focus `#E11D48`), removed `"Not published"` spam, and added clickable source links under Dashboard KPIs, district tables, Zone Cards, and map details.
- **Interactive Red Spots & Route Hazards:** Enlarged click targets (`26px`), set tooltips `interactive={false}`, added an organized **`Selected Spot Details`** panel below the map, enlarged **`IN YOUR WAY`** route hazard markers (`26px` / `38px` active / `32px` selected + `850 m` min warning circles), and added All-India focus buttons, 6 corridor presets, and cascading State/District filters.
- **Voice Alerts & Persistent Live GPS:** Fixed Chromium silent speech drops in `frontend/src/modules/alert/voiceAlert.ts` (shared `AudioContext`, `cancel() → 80 ms → resume() → speak()`, best installed English voice fallback, utterance ref, global Mute in `localStorage`) and kept `watchPosition` alive across all tabs.
