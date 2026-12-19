# Data Provenance — Accidental Zone Reminder (All-India + Andhra Pradesh & Kakinada)

**Updated:** 2026-12-19

## 1. Unified All-India Point-Level Dataset (`GET /api/zones`, `GET /api/zones/stats`)
- **Primary Source File:** `data/official/all_india_accident_zones.csv`
- **Builders:** `scripts/build_all_india_dataset.py` → `scripts/expand_all_india_official.py` → `scripts/add_ap_missing_regions.py`
- **Exact Verified Live Counts:**
  - **Unique records served:** **`1,198`**
  - **Mapped with GPS coordinates:** **`943`** across **`16` states** (`16/16` states mapped; `255` unmapped honestly left `NULL`/`UNKNOWN`)
  - **Published accidents summed:** **`8,242`** | **Published fatalities summed:** **`9,033`** | **High-risk zones:** **`559`**
- **Mapped GPS Pins by State (`943` total):**
  - **Maharashtra:** `585` (official Police 2021–2023 `.gov.in` PDF)
  - **Andhra Pradesh:** **`106`** across **`25` of `26` AP districts** *(Kakinada: `17`, Tirupati: `12`, East Godavari: `11`, Visakhapatnam: `10`, NTR: `8`, Nandyal: `7`, Srikakulam: `4`, Anakapalli: `4`, Eluru: `3`, Konaseema: `3`, Nellore: `3`, Guntur: `3`, Anantapur: `3`, West Godavari: `2`, Krishna: `2`, Chittoor: `2`, YSR Kadapa: `2`, Palnadu: `2`, Sri Sathya Sai: `2`, Kurnool: `1`, Annamayya: `1`, Alluri Sitharama Raju: `1`, Prakasam: `1`, Bapatla: `1`, Vizianagaram: `1`)*
  - **Tamil Nadu:** `36` | **Karnataka:** `31` | **Madhya Pradesh:** `28` | **Punjab:** `26` | **Haryana:** `26` | **West Bengal:** `24` | **Uttar Pradesh:** `21` | **Bihar:** `21` | **Gujarat:** `16` | **Rajasthan:** `10` | **Telangana:** `9` | **Kerala:** `2` | **Jammu And Kashmir:** `1` | **Meghalaya:** `1`
- **Verified Official & News Source Families:**
  - **Maharashtra Police 2021–2023 PDF (`s3waas.gov.in`):** `777` rows / `585` exact GPS (`33` PDF typos nulled)
  - **Punjab S.B.S. Nagar NH-344A PDF (`s3waas.gov.in`):** `25` rows / `25` exact GPS (`PB-SBS-1618-003` & `004` both preserved)
  - **MoRTH Official State Black-Spot PDFs (`morth.gov.in/backend/documents/uploaded/<State>.pdf`):** `Andhra_Pradesh`, `Bihar`, `Gujarat`, `Haryana`, `Karnataka`, `Madhya_Pradesh`, `Rajasthan`, `Tamil_Nadu`, `Uttar_Pradesh`, `West_Bengal` (verified live PDFs with fatalities & NH numbers; Nominatim-geocoded inside strict per-state bounding boxes)
  - **NHAI Official 2025–2026 PDFs (`nhai.gov.in`):** `Awarded_not_appointed_mis_sep-2026.pdf`, `Awarded_not_appointed_june25.pdf`, `Balance_for_award_sep-2026.pdf` (dead `mar2026` PDF URL replaced with live HTTP `200` `sep-2026` URL)
  - **Resolved Regional Reporting (AP Districts):** Exact verified `The Hindu` (Tirupati 48 spots, Anantapur NH-44, Chittoor, Nandyal), `Deccan Chronicle` (NH-40 Nandyal/Allagadda/Kadapa, 384 AP Black Corridors), `Times of India`, `The Federal`, and `businessdiversion.com` (Anakapalle Bypass).
- **Zero Fabrication Guarantee:**
  - Every Nominatim-derived coordinate is validated inside its state bounding box and tagged `location_source = VERIFIED_DERIVED` / `location_accuracy = APPROXIMATE`.
  - Mis-geocoded `AP-TPT-VIN` (Naidupeta), `AP-AKP-KOT` (Kasimkota/Kothuru), and `AP-PKM-DOR` (Dornala) were verified and corrected via Nominatim. `AP-VZM-KAN` label corrected to `Vizianagaram Highway Corridor (NH-26)`.
  - Unpublished counts remain `NULL` in CSV/API; no synthetic demo records loaded (`fallback_accident_record_count: 0`).

## 2. Official Andhra Pradesh District Aggregate Counts (`GET /api/zones/ap-districts`)
- `data/official/andhra_pradesh_district_blackspots_2025.csv` (**`26` AP districts, `1,247` total NH black spots; Kakinada `34`** from Rajya Sabha UQ 2034, Aug 2025).
- **UI Display Note:** The translucent `AP District Totals (26)` aggregate circles are now **OFF by default** in `AccidentMap.tsx` so users see crisp individual red spot pins rather than giant district blobs covering cities.
