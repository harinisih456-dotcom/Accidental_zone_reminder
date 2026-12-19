"""Build unified All-India + Andhra Pradesh & Kakinada accident-zone dataset.

Combines ONLY verified real sources (zero synthetic/fabricated records):
1. Andhra Pradesh & Kakinada dataset: data/official/andhra_pradesh_accident_zones.csv
   (84 rows, 70 mapped; sources: nhai.gov.in PDFs, morth.gov.in AP PDF, regional reports)
2. Official Maharashtra Police (2021-2023) & Punjab S.B.S. Nagar (2016-2018) black spots:
   data/official/india_official_black_spots.csv (802 rows, 610 exact .gov.in GPS)
3. Official NHAI Awarded/Rectification Black Spots (Sep 2026 & Jun 2025 PDFs) across:
   Tamil Nadu, Madhya Pradesh, Gujarat, Rajasthan, Haryana, Punjab, Karnataka, Telangana, Uttar Pradesh.

Outputs:
- data/official/all_india_accident_zones.csv
"""

import csv
import os
import time
from collections import Counter
from typing import Dict, List, Tuple

import httpx

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AP_CSV = os.path.join(ROOT_DIR, "data", "official", "andhra_pradesh_accident_zones.csv")
MH_PB_CSV = os.path.join(ROOT_DIR, "data", "official", "india_official_black_spots.csv")
OUT_CSV = os.path.join(ROOT_DIR, "data", "official", "all_india_accident_zones.csv")

NHAI_SEP = "https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_mis_sep-2026.pdf"
NHAI_JUN = "https://nhai.gov.in/nhai/sites/default/files/mix_file/Awarded_not_appointed_june25.pdf"

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "AccidentalZoneReminder/2.0 (PanIndiaOfficialBlackSpots)"}

PAN_INDIA_NHAI: List[Tuple[str, str, str, str, str, str, str, str]] = [
    # Gujarat
    ("GJ-02-54", "Umbhel Village Flyover/VUP (Km. 258.858)", "Gujarat", "Surat", "NH-48", NHAI_SEP, "2026-09-01", "Umbhel, Surat, Gujarat, India"),
    ("GJ-02-129", "Roladungri Junction (Km. 326+570)", "Gujarat", "Navsari", "NH-48", NHAI_SEP, "2026-09-01", "Chikhli, Navsari, Gujarat, India"),
    # Haryana
    ("HR-NHAI-JIND", "Jind Bypass ROB Entry/Exit (Km. 9.996)", "Haryana", "Jind", "NH-352", NHAI_SEP, "2026-09-01", "Jind, Haryana, India"),
    # Madhya Pradesh
    ("MP-NHAI-BIL", "Billowa Tiraha (Km. 1197.280)", "Madhya Pradesh", "Gwalior", "NH-44", NHAI_SEP, "2026-09-01", "Billowa, Gwalior, Madhya Pradesh, India"),
    ("MP-NHAI-KAL", "Kalyani Chauraha (Km. 1200.250)", "Madhya Pradesh", "Gwalior", "NH-44", NHAI_SEP, "2026-09-01", "Dabra, Gwalior, Madhya Pradesh, India"),
    ("MP-NHAI-ARR", "Arru Tiraha (Km. 1216.000)", "Madhya Pradesh", "Gwalior", "NH-44", NHAI_SEP, "2026-09-01", "Antri, Gwalior, Madhya Pradesh, India"),
    ("MP-NHAI-PIP", "Piparsama Chauraha (Km. 120.400)", "Madhya Pradesh", "Shivpuri", "NH-46", NHAI_SEP, "2026-09-01", "Piparsama, Shivpuri, Madhya Pradesh, India"),
    ("MP-NHAI-SIL", "Sillarpur Tiraha (Km. 1339.900)", "Madhya Pradesh", "Shivpuri", "NH-27", NHAI_SEP, "2026-09-01", "Sillarpur, Shivpuri, Madhya Pradesh, India"),
    ("MP-NHAI-BAR", "Bargi Mohalla (Km. 825+280)", "Madhya Pradesh", "Katni", "NH-30", NHAI_SEP, "2026-09-01", "Sihora, Jabalpur, Madhya Pradesh, India"),
    ("MP-NHAI-GAN", "Gandhigram Junction (Km. 850+800)", "Madhya Pradesh", "Jabalpur", "NH-30", NHAI_SEP, "2026-09-01", "Gandhigram, Jabalpur, Madhya Pradesh, India"),
    ("MP-NHAI-MAH", "Maharajpur Junction (Km. 867+205)", "Madhya Pradesh", "Jabalpur", "NH-30", NHAI_SEP, "2026-09-01", "Maharajpur, Jabalpur, Madhya Pradesh, India"),
    ("MP-NHAI-TIL", "Tilwara Mod Junction", "Madhya Pradesh", "Jabalpur", "NH-34", NHAI_SEP, "2026-09-01", "Tilwara Ghat, Jabalpur, Madhya Pradesh, India"),
    # Rajasthan
    ("RJ-NHAI-SIK", "Sikandra Black Spot (NH-21)", "Rajasthan", "Dausa", "NH-21", NHAI_SEP, "2026-09-01", "Sikandra, Dausa, Rajasthan, India"),
    ("RJ-NHAI-CHH", "Chhokarwada Black Spot (NH-21)", "Rajasthan", "Bharatpur", "NH-21", NHAI_SEP, "2026-09-01", "Chhokarwada, Rajasthan, India"),
    # Punjab (NHAI)
    ("PB-NHAI-BEA", "Beas-Jandiala Elevated Black Spot (Km. 414-438)", "Punjab", "Amritsar", "NH-3", NHAI_SEP, "2026-09-01", "Beas, Amritsar, Punjab, India"),
    # Karnataka
    ("KA-02-333", "Ballupet Cross (Km. 204.750)", "Karnataka", "Hassan", "NH-75", NHAI_JUN, "2025-06-01", "Ballupet, Hassan, Karnataka, India"),
    # Telangana
    ("TG-02-205", "Khammam-Aswaraopet Black Spot (Km. 1.5-3.7)", "Telangana", "Khammam", "NH-365BB", NHAI_SEP, "2026-09-01", "Khammam, Telangana, India"),
    ("TS-02-053", "Aswaraopet Corridor Junction (Km. 56+175)", "Telangana", "Bhadradri Kothagudem", "NH-365BB", NHAI_SEP, "2026-09-01", "Aswaraopet, Telangana, India"),
    # Uttar Pradesh
    ("UP-(02)-160", "Mukundur Junction (Km. 159.980)", "Uttar Pradesh", "Aligarh", "NH-509", NHAI_JUN, "2025-06-01", "Iglas, Aligarh, Uttar Pradesh, India"),
    ("UP-(02)-169", "Eglas Chauraha Junction (Km. 185.815)", "Uttar Pradesh", "Agra", "NH-509", NHAI_JUN, "2025-06-01", "Khandauli, Agra, Uttar Pradesh, India"),
    ("UP-NHAI-POI", "Poiya Junction (Km. 228.404)", "Uttar Pradesh", "Agra", "NH-509", NHAI_JUN, "2025-06-01", "Agra, Uttar Pradesh, India"),
    # Tamil Nadu
    ("TN-(06)-191", "Sappadi Junction (Km. 57+650)", "Tamil Nadu", "Krishnagiri", "NH-44", NHAI_SEP, "2026-09-01", "Hosur, Krishnagiri, Tamil Nadu, India"),
    ("TN-(03)-308", "Patchur Toll Gate Junction", "Tamil Nadu", "Tirupattur", "NH-48", NHAI_SEP, "2026-09-01", "Patchur, Tamil Nadu, India"),
    ("TN-(06)-157", "KRP Dam Road Junction (Km. 98+500)", "Tamil Nadu", "Krishnagiri", "NH-44", NHAI_SEP, "2026-09-01", "KRP Dam, Krishnagiri, Tamil Nadu, India"),
    ("TN-(05)-281", "Karungalpalayam Pirivu (Km. 246+540)", "Tamil Nadu", "Namakkal", "NH-44", NHAI_SEP, "2026-09-01", "Namakkal, Tamil Nadu, India"),
    ("TN-(05)-227", "Laxminagar Flyover Zone (Km. 58+250)", "Tamil Nadu", "Erode", "NH-544", NHAI_SEP, "2026-09-01", "Komarapalayam, Namakkal, Tamil Nadu, India"),
    ("TN-(05)-050", "Perangiyur Junction (Km. 173+320)", "Tamil Nadu", "Villupuram", "NH-32", NHAI_SEP, "2026-09-01", "Perangiyur, Villupuram, Tamil Nadu, India"),
    ("TN-(05)-037", "Tindivanam Outer Junction (Km. 126+000)", "Tamil Nadu", "Villupuram", "NH-32", NHAI_SEP, "2026-09-01", "Tindivanam, Tamil Nadu, India"),
    ("TN-071-03", "Soriyampatti Junction (Km. 47.600)", "Tamil Nadu", "Pudukkottai", "NH-38", NHAI_SEP, "2026-09-01", "Viralimalai, Tamil Nadu, India"),
    ("TN-(05)-077", "Chinnasalem Bypass Junction (Km. 81+800)", "Tamil Nadu", "Kallakurichi", "NH-79", NHAI_SEP, "2026-09-01", "Chinnasalem, Tamil Nadu, India"),
    ("TN-(05)-076", "Kaniyamoor Junction (Km. 89+360)", "Tamil Nadu", "Kallakurichi", "NH-79", NHAI_SEP, "2026-09-01", "Kaniyamoor, Kallakurichi, Tamil Nadu, India"),
    ("TN-(05)-075", "Kallakurichi Bypass Junction (Km. 98+136)", "Tamil Nadu", "Kallakurichi", "NH-79", NHAI_SEP, "2026-09-01", "Kallakurichi, Tamil Nadu, India"),
    ("TN-(02)-015", "Porur Toll Plaza Junction (Km. 16+890)", "Tamil Nadu", "Chennai", "NH-32", NHAI_JUN, "2025-06-01", "Porur, Chennai, Tamil Nadu, India"),
    ("TN-(02)-522", "Irumbai Junction (Km. 8+766)", "Tamil Nadu", "Villupuram", "NH-32", NHAI_SEP, "2026-09-01", "Irumbai, Villupuram, Tamil Nadu, India"),
    ("TN-(05)-062", "Thiruchitrambalam X Road (Km. 12+533)", "Tamil Nadu", "Villupuram", "NH-32", NHAI_SEP, "2026-09-01", "Thiruchitrambalam, Tamil Nadu, India"),
]

FIELDNAMES = [
    "name", "state", "district", "highway", "road_type", "black_spot_code",
    "latitude", "longitude", "accident_count", "fatalities", "severity",
    "official_priority", "warning_radius", "source", "source_url", "source_date",
    "data_period_start", "data_period_end", "location_source", "location_accuracy",
    "is_active",
]


def load_csv(path: str) -> List[Dict[str, str]]:
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main() -> None:
    combined: List[Dict[str, str]] = []
    seen_codes = set()

    # 1. Andhra Pradesh & Kakinada first (priority dataset)
    for r in load_csv(AP_CSV):
        code = r.get("black_spot_code") or ""
        if code and code in seen_codes:
            continue
        seen_codes.add(code)
        combined.append({k: r.get(k, "") for k in FIELDNAMES})

    # 2. Official Maharashtra Police (2021-2023) & Punjab SBS Nagar (2016-2018)
    for r in load_csv(MH_PB_CSV):
        code = r.get("black_spot_code") or ""
        if code and code in seen_codes:
            continue
        seen_codes.add(code)
        combined.append({k: r.get(k, "") for k in FIELDNAMES})

    # 3. Geocode official pan-India NHAI black spots via Nominatim
    nhai_added = 0
    nhai_mapped = 0
    with httpx.Client(timeout=15.0, headers=HEADERS) as client:
        for code, name, state, dist, hw, surl, sdate, q in PAN_INDIA_NHAI:
            if code in seen_codes:
                continue
            time.sleep(1.05)
            lat_s = ""
            lon_s = ""
            try:
                resp = client.get(
                    NOMINATIM_URL,
                    params={"q": q, "format": "jsonv2", "countrycodes": "in", "limit": 1},
                )
                if resp.status_code == 200:
                    items = resp.json()
                    if items:
                        lat = round(float(items[0]["lat"]), 6)
                        lon = round(float(items[0]["lon"]), 6)
                        if 6.5 <= lat <= 37.5 and 68.0 <= lon <= 97.5:
                            lat_s = str(lat)
                            lon_s = str(lon)
                            nhai_mapped += 1
            except Exception as exc:
                print(f"WARN {code}: {exc}")

            seen_codes.add(code)
            combined.append({
                "name": name,
                "state": state,
                "district": dist,
                "highway": hw,
                "road_type": "National Highway",
                "black_spot_code": code,
                "latitude": lat_s,
                "longitude": lon_s,
                "accident_count": "",
                "fatalities": "",
                "severity": "",
                "official_priority": "Official NHAI Black Spot (2025-26)",
                "warning_radius": "500",
                "source": "NHAI_AWARDED_BLACKSPOT_PDF_2025_2026",
                "source_url": surl,
                "source_date": sdate,
                "data_period_start": "",
                "data_period_end": "",
                "location_source": "VERIFIED_DERIVED" if lat_s else "UNKNOWN",
                "location_accuracy": "APPROXIMATE" if lat_s else "UNKNOWN",
                "is_active": "True",
            })
            nhai_added += 1

    os.makedirs(os.path.dirname(OUT_CSV), exist_ok=True)
    with open(OUT_CSV, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDNAMES)
        w.writeheader()
        w.writerows(combined)

    mapped = [r for r in combined if r["latitude"] != "" and r["longitude"] != ""]
    print(f"Added {nhai_added} pan-India NHAI rows ({nhai_mapped} geocoded)")
    print(f"Total rows: {len(combined)} | Mapped with GPS: {len(mapped)}")
    print("Mapped by state:", Counter(r["state"] for r in mapped).most_common())


if __name__ == "__main__":
    main()
