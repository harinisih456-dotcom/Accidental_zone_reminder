"""Deterministic ETL script to extract verified official Indian black-spot datasets
from authentic Government of India (.gov.in S3WaaS) PDF publications into
data/official/india_official_black_spots.csv.

Principles:
- Never fabricates missing or corrupted coordinates (resets out-of-state typos to NULL).
- Preserves exact source attribution, URLs, publication dates, and study periods.
"""

import csv
import os
import re
import sys
from typing import Any, Dict, List, Optional, Tuple

import httpx
import pdfplumber

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT_CSV = os.path.join(ROOT_DIR, "data", "official", "india_official_black_spots.csv")

MH_PDF_URL = "https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/01/202501241645153799.pdf"
PB_PDF_URL = "https://cdn.s3waas.gov.in/s308d98638c6fcd194a4b1e6992063e944/uploads/2019/12/2019122090.pdf"

MH_LAT_BOUNDS = (15.5, 22.3)
MH_LON_BOUNDS = (72.5, 81.2)
PB_LAT_BOUNDS = (29.5, 32.7)
PB_LON_BOUNDS = (73.8, 77.0)

ROAD_TYPE_MAP = {
    "NH": "National Highway",
    "SH": "State Highway",
    "EW": "Expressway",
    "OR": "Other Road",
    "MDR": "Major District Road",
}


def clean_cell(val: Optional[str]) -> str:
    if not val:
        return ""
    return " ".join(str(val).replace("\n", " ").split()).strip()


def parse_int(val: str) -> Optional[int]:
    val = clean_cell(val)
    if not val or val in {"-", "NIL", "NA", "N/A"}:
        return 0 if val == "-" else None
    digits = re.sub(r"[^\d]", "", val)
    return int(digits) if digits else None


def parse_coord_tokens(raw: str) -> List[float]:
    """Parse decimal or DMS coordinate values from a table cell."""
    if not raw:
        return []
    text = str(raw).strip()
    if text in {"-", "NIL", "NA", "N/A", "Not Available", ""}:
        return []

    results: List[float] = []
    # 1. Check DMS like 18*11'43" or 75°19'56"
    dms_matches = re.findall(r"(\d{1,3})\s*[*°]\s*(\d{1,2})\s*['’]\s*(\d{1,2}(?:\.\d+)?)\s*[\"”]?", text)
    if dms_matches:
        for d, m, s in dms_matches:
            deg, mins, secs = float(d), float(m), float(s)
            if mins < 60 and secs < 60:
                results.append(round(deg + mins / 60.0 + secs / 3600.0, 6))
        if results:
            return results

    # 2. Standard decimal values (with optional N/E/S/W suffix or comma)
    for line in re.split(r"[\n,;]+", text):
        token = line.strip().upper().rstrip("°").rstrip("N").rstrip("E")
        token = re.sub(r"-[NS]$", "", token).strip()
        if not token:
            continue
        # Reject multi-dot typos like 19.34.0209
        if token.count(".") > 1:
            continue
        m = re.search(r"[-+]?\d+\.\d+|\d{2}", token)
        if m:
            try:
                val = float(m.group(0))
                if -180.0 <= val <= 180.0:
                    results.append(round(val, 6))
            except ValueError:
                continue
    return results


def validate_pair(
    raw_lat: str,
    raw_lon: str,
    lat_bounds: Tuple[float, float],
    lon_bounds: Tuple[float, float],
) -> Tuple[Optional[float], Optional[float], str]:
    """Validate coordinate pair against state bounds. Never fabricates coordinates."""
    lats = parse_coord_tokens(raw_lat)
    lons = parse_coord_tokens(raw_lon)
    if not lats or not lons:
        return None, None, "UNKNOWN"

    lat, lon = lats[0], lons[0]
    accuracy = "APPROXIMATE" if (len(lats) > 1 or len(lons) > 1) else "EXACT"

    if lat_bounds[0] <= lat <= lat_bounds[1] and lon_bounds[0] <= lon <= lon_bounds[1]:
        return lat, lon, accuracy

    # Check if latitude and longitude columns were accidentally swapped in source PDF
    if lat_bounds[0] <= lon <= lat_bounds[1] and lon_bounds[0] <= lat <= lon_bounds[1]:
        return lon, lat, accuracy

    # Out-of-state typo in PDF (do NOT guess intended coordinate)
    return None, None, "UNKNOWN"


def download_if_needed(url: str, cache_path: str) -> str:
    if os.path.exists(cache_path) and os.path.getsize(cache_path) > 1000:
        return cache_path
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    resp = httpx.get(url, timeout=60, follow_redirects=True)
    resp.raise_for_status()
    with open(cache_path, "wb") as f:
        f.write(resp.content)
    return cache_path


def extract_maharashtra_records(pdf_path: str) -> Tuple[List[Dict[str, Any]], int]:
    records: List[Dict[str, Any]] = []
    rejected_coords = 0
    current_road_category = "National Highway"
    seen_codes = set()
    seq = 0

    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            tables = page.extract_tables()
            for table in tables:
                for row in table:
                    cells = [clean_cell(c) for c in row]
                    joined = " ".join(cells)

                    if "National Highway (NH)" in joined:
                        current_road_category = "National Highway"
                        continue
                    if "State Highway (SH)" in joined:
                        current_road_category = "State Highway"
                        continue
                    if "Expressway (EW)" in joined:
                        current_road_category = "Expressway"
                        continue
                    if "Main District Road (MDR)" in joined:
                        current_road_category = "Major District Road"
                        continue
                    if "Other Road (OR)" in joined:
                        current_road_category = "Other Road"
                        continue

                    if len(cells) < 18:
                        continue

                    # Data rows have cells[0] == '' and cells[1] as integer Sr. No.
                    if cells[0] != "" or not cells[1].isdigit():
                        continue
                    # Skip the PDF column-number header row (1, 2, 3, 4, 5...)
                    if cells[1] == "1" and cells[2] == "2" and cells[3] == "3":
                        continue

                    district = cells[2]
                    police_station = cells[3]
                    highway = cells[4]
                    location_name = cells[5]
                    if not district or not location_name:
                        continue

                    acc_total = parse_int(cells[11])
                    if acc_total is None:
                        parts = [parse_int(cells[8]) or 0, parse_int(cells[9]) or 0, parse_int(cells[10]) or 0]
                        acc_total = sum(parts) if any(parts) else None

                    fat_total = parse_int(cells[15])
                    if fat_total is None:
                        parts = [parse_int(cells[12]) or 0, parse_int(cells[13]) or 0, parse_int(cells[14]) or 0]
                        fat_total = sum(parts) if any(parts) else None

                    raw_lat = row[16] if len(row) > 16 else ""
                    raw_lon = row[17] if len(row) > 17 else ""
                    lat, lon, accuracy = validate_pair(raw_lat or "", raw_lon or "", MH_LAT_BOUNDS, MH_LON_BOUNDS)
                    if (raw_lat and clean_cell(raw_lat) not in {"", "-"}) and lat is None:
                        rejected_coords += 1

                    seq += 1
                    cat_slug = {
                        "National Highway": "NH",
                        "State Highway": "SH",
                        "Expressway": "EW",
                        "Major District Road": "MDR",
                        "Other Road": "OR",
                    }.get(current_road_category, "RD")
                    code = f"MH-BS-2123-{cat_slug}-{seq:04d}"
                    while code in seen_codes:
                        seq += 1
                        code = f"MH-BS-2123-{cat_slug}-{seq:04d}"
                    seen_codes.add(code)

                    severity = None
                    if acc_total and acc_total > 0 and fat_total is not None:
                        severity = f"{round((fat_total / acc_total) * 100.0, 1)}"

                    display_name = location_name
                    if police_station and police_station.lower() not in location_name.lower():
                        ps_label = (
                            police_station
                            if re.search(r"(\bP\.?\s*S\.?$|police\s+station)", police_station, re.I)
                            else f"{police_station} PS"
                        )
                        display_name = f"{location_name} ({ps_label})"

                    records.append({
                        "name": display_name,
                        "state": "Maharashtra",
                        "district": district.title(),
                        "highway": highway or current_road_category,
                        "road_type": current_road_category,
                        "black_spot_code": code,
                        "latitude": lat if lat is not None else "",
                        "longitude": lon if lon is not None else "",
                        "accident_count": acc_total if acc_total is not None else "",
                        "fatalities": fat_total if fat_total is not None else "",
                        "severity": severity or "",
                        "official_priority": "Official Black Spot (2021-2023)",
                        "warning_radius": 500,
                        "source": "MAHARASHTRA_POLICE_BLACK_SPOT_2021_2023",
                        "source_url": MH_PDF_URL,
                        "source_date": "2025-01-24",
                        "data_period_start": "2021-01-01",
                        "data_period_end": "2023-12-31",
                        "location_source": "OFFICIAL" if lat is not None else "UNKNOWN",
                        "location_accuracy": accuracy,
                        "is_active": True,
                    })

    return records, rejected_coords


def extract_punjab_records(pdf_path: str) -> Tuple[List[Dict[str, Any]], int]:
    records: List[Dict[str, Any]] = []
    rejected_coords = 0

    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for row in table:
                    cells = [clean_cell(c) for c in row]
                    if len(cells) < 14 or not cells[0].isdigit():
                        continue
                    # Skip the PDF column-number header row (1, 2, 3, 4...)
                    if cells[0] == "1" and cells[1] == "2" and cells[2] == "3":
                        continue

                    sr_no = int(cells[0])
                    location_name = cells[1]
                    police_station = cells[2]
                    highway = cells[3]
                    raw_lat = row[4] or ""
                    raw_lon = row[5] or ""
                    lat, lon, accuracy = validate_pair(raw_lat, raw_lon, PB_LAT_BOUNDS, PB_LON_BOUNDS)
                    if clean_cell(raw_lat) and lat is None:
                        rejected_coords += 1

                    c2016 = parse_int(cells[6]) or 0
                    c2017 = parse_int(cells[7]) or 0
                    c2018 = parse_int(cells[8]) or 0
                    acc_total = c2016 + c2017 + c2018
                    fat_total = parse_int(cells[9])
                    ranking = cells[13]

                    severity = None
                    if acc_total > 0 and fat_total is not None:
                        severity = f"{round((fat_total / acc_total) * 100.0, 1)}"

                    ps_label = (
                        police_station
                        if re.search(r"(\bP\.?\s*S\.?$|police\s+station)", police_station, re.I)
                        else f"{police_station} PS"
                    )
                    display_name = f"{location_name} ({ps_label})" if police_station else location_name

                    records.append({
                        "name": display_name,
                        "state": "Punjab",
                        "district": "Shaheed Bhagat Singh Nagar",
                        "highway": highway or "NH 344-A",
                        "road_type": "National Highway" if "NH" in (highway or "") else "State/District Road",
                        "black_spot_code": f"PB-SBS-1618-{sr_no:03d}",
                        "latitude": lat if lat is not None else "",
                        "longitude": lon if lon is not None else "",
                        "accident_count": acc_total,
                        "fatalities": fat_total if fat_total is not None else "",
                        "severity": severity or "",
                        "official_priority": ranking or "Official Black Spot",
                        "warning_radius": 500,
                        "source": "PUNJAB_SBS_NAGAR_BLACK_SPOT_2016_2018",
                        "source_url": PB_PDF_URL,
                        "source_date": "2019-12-20",
                        "data_period_start": "2016-01-01",
                        "data_period_end": "2018-12-31",
                        "location_source": "OFFICIAL" if lat is not None else "UNKNOWN",
                        "location_accuracy": accuracy,
                        "is_active": True,
                    })

    return records, rejected_coords


def main() -> None:
    cache_dir = os.path.join(ROOT_DIR, ".cache_official_pdfs")
    mh_pdf = download_if_needed(MH_PDF_URL, os.path.join(cache_dir, "mh_blackspots_2021_2023.pdf"))
    pb_pdf = download_if_needed(PB_PDF_URL, os.path.join(cache_dir, "pb_sbs_nagar_2016_2018.pdf"))

    mh_records, mh_rejected = extract_maharashtra_records(mh_pdf)
    pb_records, pb_rejected = extract_punjab_records(pb_pdf)
    all_records = mh_records + pb_records

    os.makedirs(os.path.dirname(OUTPUT_CSV), exist_ok=True)
    fieldnames = [
        "name",
        "state",
        "district",
        "highway",
        "road_type",
        "black_spot_code",
        "latitude",
        "longitude",
        "accident_count",
        "fatalities",
        "severity",
        "official_priority",
        "warning_radius",
        "source",
        "source_url",
        "source_date",
        "data_period_start",
        "data_period_end",
        "location_source",
        "location_accuracy",
        "is_active",
    ]

    with open(OUTPUT_CSV, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(all_records)

    with_coords = sum(1 for r in all_records if r["latitude"] != "" and r["longitude"] != "")
    print(f"Maharashtra extracted: {len(mh_records)} (rejected out-of-bounds coords: {mh_rejected})")
    print(f"Punjab SBS Nagar extracted: {len(pb_records)} (rejected out-of-bounds coords: {pb_rejected})")
    print(f"Total official black spots written to {OUTPUT_CSV}: {len(all_records)} ({with_coords} with verified GPS)")


if __name__ == "__main__":
    main()
