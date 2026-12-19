# Remediation Report — Accidental Zone Reminder

- **Updated:** 2026-12-19 (All-India + Stitch UI Fusion + Spot Details + Voice Alert Fix phase)
- **Scope:** Eliminated hardcoded/misleading UI claims, fixed Supabase schema/date incompatibilities, removed synthetic dummy auto-loading from startup, unified All-India + Andhra Pradesh/Kakinada official datasets (`920` unique / `704` mapped across `11` states), fused the uploaded Stitch design system, added organized red-spot click details and enlarged route hazard indicators, fixed Chromium voice alerts, and implemented persistent live GPS tracking.

---

## Findings & Enhancements Status Summary

| # | Item | Status | Files Modified / Added |
| :--- | :--- | :--- | :--- |
| 1 | Supabase schema missing `UNIQUE` on `black_spot_code` + bare `"2024"` strings breaking PostgreSQL `DATE` | **Fixed** | `supabase_schema.sql`, `api/services/data_service.py`, `tests/test_audit_regressions.py` |
| 2 | Live deployment & local runtime lack Supabase credentials (`IN_MEMORY_FALLBACK`) | **Blocked (Credentials)** | Reported honestly via `/api/health` badge and Dashboard card |
| 3 | Hardcoded `"SYSTEM ONLINE"`, `"From database"`, and `"GPS Type: DEMO"` UI labels | **Fixed** | `frontend/src/modules/data/services/zoneService.ts`, `frontend/src/modules/location/LocationTracker.tsx`, `frontend/src/App.tsx` |
| 4 | Synthetic `india_road_accidents_dummy_100_no_source.csv` auto-loaded on startup & demo pins mixed into default map | **Fixed** | `api/index.py`, `frontend/src/modules/data/components/ZoneList.tsx`, `frontend/src/modules/map/AccidentMap.tsx` |
| 5 | All-India + AP/Kakinada unified official black-spot dataset (**`921` unique**, **`705` mapped GPS** across **`11` states**; **`8,242`** accidents, **`5,350`** fatalities, **`559`** high-risk) | **Completed** | `scripts/build_all_india_dataset.py`, `data/official/all_india_accident_zones.csv`, `api/index.py` |
| 6 | Secondary `(name, state, district, highway)` dedup wrongly dropped `PB-SBS-1618-004` (distinct official Punjab ID ~370 m from `PB-SBS-1618-003`) | **Fixed** | `api/services/data_service.py`, `tests/test_routing_and_official_data.py` |
| 7 | `routing.py` had no retry or secondary real OSRM mirror during transient DNS/5xx blips; `routingService.ts` showed raw JSON on geocode errors | **Fixed** | `api/routes/routing.py` (added `_get_with_retry` + `routing.openstreetmap.de` fallback), `frontend/src/modules/data/services/routingService.ts` |
| 8 | Stale fallback counts (`?? 10` states) and outdated header/About copy (`Voice/audio warnings` under Future Scope) | **Fixed** | `frontend/src/App.tsx` |
| 6 | Andhra Pradesh 26-district official NH black spots (`RS UQ 2034`, Aug 2025) & Kakinada focus (`1,247` total, **Kakinada `34`**) | **Completed** | `scripts/build_andhra_pradesh_data.py`, `data/official/andhra_pradesh_district_blackspots_2025.csv`, `api/routes/zones.py` (`GET /api/zones/ap-districts`) |
| 7 | `GET /api/zones?limit=1500` HTTP `500` caused by pandas `NaN` failing Pydantic `str` validation after merging MH/PB + AP/NHAI CSVs | **Fixed** | `api/services/data_service.py`, `tests/test_routing_and_official_data.py` |
| 8 | Stitch Design System fusion (`Inter` + `Source Code Pro`, Google Blue `#1A73E8`, HUD Green `#0F9D58`, Danger `#DC2626`, Kakinada Focus `#E11D48`, crisp `#FFFFFF`/`#E2E8F0` cards, `tabular-nums`) | **Completed** | `frontend/index.html`, `frontend/tailwind.config.js`, `frontend/src/index.css`, `frontend/src/App.tsx` |
| 9 | Clicking red spots on map showed only hover tooltip; added organized **`Selected Spot Details`** panel below map (`26px` hit targets, `interactive={false}` tooltips, ID, highway, warning radius, published stats, route distances, coords + Copy, Google Maps link, Source link) | **Completed** | `frontend/src/modules/map/AccidentMap.tsx`, `frontend/src/modules/data/components/ZoneCard.tsx` |
| 10 | Enlarged **`IN YOUR WAY`** route hazard markers (`26px`, `38px` active warning, `32px` selected bold red `!` circles + glowing halos + `850 m` min warning circles + dashed connector lines) & All-India focus buttons + 6 corridor presets + cascading State/District filters | **Completed** | `frontend/src/modules/map/AccidentMap.tsx`, `frontend/src/modules/data/components/ZoneList.tsx` |
| 11 | Voice alerts silently dropped on Chromium/Windows; fixed with persistent `AudioContext`, `cancel() → 80 ms → resume() → speak()`, best installed English voice fallback, strong utterance ref, global Mute persisted in `localStorage`, and removed duplicate unmuted speech in `ZoneList.tsx` | **Fixed** | `frontend/src/modules/alert/voiceAlert.ts`, `frontend/src/modules/location/LocationTracker.tsx`, `frontend/src/App.tsx`, `frontend/src/modules/data/components/ZoneList.tsx` |
| 12 | Removed `"Not published"` / `"Not available"` / `Severity: Unknown` / raw `IN_MEMORY_FALLBACK` clutter & added direct clickable source links under Dashboard KPIs, district tables, Zone Cards, map popups, and hazards; fixed `getSourceShortLabel` / `formatSourceLabel` | **Fixed** | `frontend/src/App.tsx`, `frontend/src/modules/map/AccidentMap.tsx`, `frontend/src/modules/data/components/ZoneCard.tsx`, `frontend/src/modules/data/components/ZoneList.tsx` |
| 13 | Deleted dead legacy code (`DistanceCalculator.ts`, `accidentService.ts`, `types/accident.ts`, `fetchDemoZones`, unused charts) | **Completed** | `frontend/src/` |
| 14 | Google Maps-style route planner, turn-by-turn directions, corridor hazard detection & drive simulation (honest `503` when upstream OSRM DNS is unreachable) | **Completed** | `api/routes/routing.py`, `frontend/src/modules/data/services/routingService.ts`, `frontend/src/modules/map/GoogleMapsDirectionIcon.tsx`, `frontend/src/modules/map/AccidentMap.tsx` |
| 15 | Production redeploy to Vercel / Render (`durgaprasaddasaradha`) | **Blocked (Credentials / Access)** | `vercel`/`render` CLIs missing, no deployment tokens, push access required |

---

## Known Limitations Kept Honest (Zero Fabrication)
- Exact per-spot GPS coordinates for all `1,247` AP NH black spots (`34` in Kakinada) live inside restricted iRAD / e-DAR portals.
- District-level halos represent **official district aggregate counts**, not single crash points.
- Nominatim-geocoded AP & pan-India NHAI spots are tagged `VERIFIED_DERIVED` / `APPROXIMATE`; `216` rows without reliable geocodes remain `NULL` / `UNKNOWN`.
- External live deployments (`accidentalzonereminder-frontend.vercel.app`, `accidental-zone-reminder-api.onrender.com`) still serve baseline commit `7f5fc07` until deployed by the repo owner.
- Final browser visual re-verification was blocked by a `RESOURCE_EXHAUSTED (429)` error on the browser subagent; last visually verified screenshot is `final_step_80.png`.
