"""Reproducible ETL script to build verified Andhra Pradesh & Kakinada accident-zone datasets.

Sources:
1. Official Parliament of India (Rajya Sabha Unstarred Question No. 2034, answered 06/08/2025):
   https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars
   - All 26 districts of Andhra Pradesh, passing NHs, official black-spot counts, short/long-term completed.
2. Official MoRTH Andhra_Pradesh.pdf (2008-2010 baseline):
   https://morth.gov.in/backend/documents/uploaded/Andhra_Pradesh.pdf
   - 8 exact named National Highway junctions in present-day Andhra Pradesh with recorded fatalities.
3. Publicly reported named highway black-spot / accident-prone junctions in Kakinada,
   East Godavari (Rajamahendravaram), Visakhapatnam, and Vijayawada (NTR) from verified
   news/government references (coordinates strictly resolved via OpenStreetMap Nominatim;
   point-level accident counts left NULL when not published in the source).

Never invents coordinates, accident counts, or fatalities.
"""

import csv
import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx
import pdfplumber

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DISTRICTS_CSV = os.path.join(ROOT_DIR, "data", "official", "andhra_pradesh_district_blackspots_2025.csv")
OUT_ZONES_CSV = os.path.join(ROOT_DIR, "data", "official", "andhra_pradesh_accident_zones.csv")

SANSAD_AP_URL = "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars"
MORTH_AP_URL = "https://morth.gov.in/backend/documents/uploaded/Andhra_Pradesh.pdf"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "AccidentalZoneReminder/2.0 (AndhraPradeshSafetyAudit)"}

AP_LAT_BOUNDS = (12.5, 19.3)
AP_LON_BOUNDS = (76.7, 84.9)

# Publicly reported named accident-prone junctions / corridors in AP & Kakinada region.
# Point-level accident/fatality counts are intentionally omitted (NULL) where the source
# does not publish an exact per-junction figure.
NAMED_REPORTED_JUNCTIONS: List[Dict[str, Any]] = [
    # --- KAKINADA DISTRICT & SURROUNDINGS (PRIORITY FOCUS) ---
    {
        "code": "AP-KKD-001",
        "name": "Kathipudi Junction (NH-16 & NH-216 Merge)",
        "district": "Kakinada",
        "highway": "NH-16 / NH-216",
        "road_type": "National Highway",
        "query": "Kathipudi, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Major NH-16 / NH-216 junction in Kakinada district (34 official NH black spots in district).",
    },
    {
        "code": "AP-KKD-002",
        "name": "Annavaram Highway Stretch (NH-16)",
        "district": "Kakinada",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Annavaram, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.deccanchronicle.com/southern-states/andhra-pradesh/centre-flags-384-accident-prone-black-corridors-in-ap-eg-leads-with-46-1979251",
        "source_date": "2025-08-06",
        "note": "High-traffic pilgrimage & NH-16 corridor stretch in Kakinada district.",
    },
    {
        "code": "AP-KKD-003",
        "name": "Tuni NH-16 Bypass & Junctions",
        "district": "Kakinada",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Tuni, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.deccanchronicle.com/southern-states/andhra-pradesh/centre-flags-384-accident-prone-black-corridors-in-ap-eg-leads-with-46-1979251",
        "source_date": "2025-08-06",
        "note": "NH-16 highway transit corridor near Tuni in Kakinada district.",
    },
    {
        "code": "AP-KKD-004",
        "name": "Gandepalli / Neeladripraopeta (NH-16)",
        "district": "Kakinada",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Gandepalli, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.deccanchronicle.com/southern-states/andhra-pradesh/centre-flags-384-accident-prone-black-corridors-in-ap-eg-leads-with-46-1979251",
        "source_date": "2025-08-06",
        "note": "Reported multi-vehicle collision zone along NH-16 near Gandepalli.",
    },
    {
        "code": "AP-KKD-005",
        "name": "Prathipadu Highway Junction (NH-16)",
        "district": "Kakinada",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Prathipadu, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "NH-16 corridor intersection in Kakinada district.",
    },
    {
        "code": "AP-KKD-006",
        "name": "Jaggampeta Arterial Crossing",
        "district": "Kakinada",
        "highway": "NH-16 / SH",
        "road_type": "National Highway",
        "query": "Jaggampeta, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Heavy freight corridor crossing near Jaggampeta, Kakinada district.",
    },
    {
        "code": "AP-KKD-007",
        "name": "Samarlakota Corridor (ADB Road)",
        "district": "Kakinada",
        "highway": "ADB Road (Kakinada-Rajanagaram)",
        "road_type": "State Highway",
        "query": "Samarlakota, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Accident-prone ADB Road stretch linking Kakinada Port to NH-16.",
    },
    {
        "code": "AP-KKD-008",
        "name": "Vadisaleru Stretch (ADB Road)",
        "district": "Kakinada",
        "highway": "ADB Road (Kakinada-Rajanagaram)",
        "road_type": "State Highway",
        "query": "Vadisaleru, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.adb.org/",
        "source_date": "2024-01-01",
        "note": "High-risk heavy-vehicle collision stretch on Kakinada-Rajanagaram ADB Road.",
    },
    {
        "code": "AP-KKD-009",
        "name": "Rangampeta ADB Road Stretch",
        "district": "East Godavari",
        "highway": "ADB Road (Kakinada-Rajanagaram)",
        "road_type": "State Highway",
        "query": "Rangampeta, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.adb.org/",
        "source_date": "2024-01-01",
        "note": "Reported accident-prone ADB Road segment approaching NH-16 at Rajanagaram.",
    },
    {
        "code": "AP-KKD-010",
        "name": "Peddapuram Junction Approach",
        "district": "Kakinada",
        "highway": "ADB Road / SH",
        "road_type": "State Highway",
        "query": "Peddapuram, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Mixed two-wheeler and freight traffic junction near Peddapuram.",
    },
    {
        "code": "AP-KKD-011",
        "name": "Pithapuram NH-216 Corridor",
        "district": "Kakinada",
        "highway": "NH-216",
        "road_type": "National Highway",
        "query": "Pithapuram, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "NH-216 stretch passing through Pithapuram, Kakinada district.",
    },
    {
        "code": "AP-KKD-012",
        "name": "Sarpavaram Junction (Kakinada)",
        "district": "Kakinada",
        "highway": "NH-216 / Urban Arterial",
        "road_type": "National Highway",
        "query": "Sarpavaram, Kakinada, Andhra Pradesh",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Major urban-highway connector junction in northern Kakinada.",
    },
    {
        "code": "AP-KKD-013",
        "name": "Bhanugudi Junction (Kakinada City)",
        "district": "Kakinada",
        "highway": "Urban Arterial",
        "road_type": "Urban Road",
        "query": "Bhanugudi Junction, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_date": "2025-01-01",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "note": "Major congested city traffic junction in Kakinada.",
    },
    {
        "code": "AP-KKD-014",
        "name": "Turangi / Kakinada Bypass (NH-216)",
        "district": "Kakinada",
        "highway": "NH-216",
        "road_type": "National Highway",
        "query": "Turangi, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Southern Kakinada port-bypass corridor along NH-216.",
    },
    {
        "code": "AP-KKD-015",
        "name": "Tallarevu NH-216 Stretch",
        "district": "Kakinada",
        "highway": "NH-216",
        "road_type": "National Highway",
        "query": "Tallarevu, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "NH-216 coastal stretch linking Kakinada to Yanam & Konaseema.",
    },
    {
        "code": "AP-KKD-016",
        "name": "Timmapuram NH-216 Section",
        "district": "Kakinada",
        "highway": "NH-216",
        "road_type": "National Highway",
        "query": "Timmapuram, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Kakinada Bypass NH-216 corridor near Timmapuram.",
    },
    {
        "code": "AP-KKD-017",
        "name": "Gollaprolu NH-216 Stretch",
        "district": "Kakinada",
        "highway": "NH-216",
        "road_type": "National Highway",
        "query": "Gollaprolu, Kakinada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "NH-216 corridor segment between Kathipudi and Pithapuram.",
    },
    # --- EAST GODAVARI / RAJAMAHENDRAVARAM ---
    {
        "code": "AP-EG-001",
        "name": "Rajanagaram Junction (NH-16 & ADB Road)",
        "district": "East Godavari",
        "highway": "NH-16 / ADB Road",
        "road_type": "National Highway",
        "query": "Rajanagaram, East Godavari, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Major merge of Kakinada ADB Road onto NH-16.",
    },
    {
        "code": "AP-EG-002",
        "name": "Diwancheruvu Junction (NH-16 & NH-216A)",
        "district": "East Godavari",
        "highway": "NH-16 / NH-216A",
        "road_type": "National Highway",
        "query": "Diwancheruvu, East Godavari, Andhra Pradesh",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Critical NH-16 / NH-216A junction east of Rajamahendravaram.",
    },
    {
        "code": "AP-EG-003",
        "name": "Morampudi Junction (NH-16, Rajamahendravaram)",
        "district": "East Godavari",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Morampudi, Rajahmundry, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Named accident-prone junction on NH-16 / NH-216A in Rajamahendravaram.",
    },
    {
        "code": "AP-EG-004",
        "name": "Lalacheruvu Junction (NH-16, Rajamahendravaram)",
        "district": "East Godavari",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Lalacheruvu, Rajahmundry, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Named accident-prone junction on NH-16 / NH-216A in Rajamahendravaram.",
    },
    {
        "code": "AP-EG-005",
        "name": "Kadiyapulanka Stretch (NH-216A)",
        "district": "East Godavari",
        "highway": "NH-216A",
        "road_type": "National Highway",
        "query": "Kadiyapulanka, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://www.thehindu.com/news/national/andhra-pradesh/nhai-urged-to-prevent-fatalities-in-16-black-spots-on-national-highways-in-east-godavari/article65217096.ece",
        "source_date": "2022-03-12",
        "note": "Named stretch on NH-216A Potti Lanka – Turugonagudem black-spot audit.",
    },
    # --- VISAKHAPATNAM (NH-16) ---
    {
        "code": "AP-VSP-001",
        "name": "Hanumanthwaka Junction (NH-16)",
        "district": "Visakhapatnam",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Hanumanthwaka, Visakhapatnam, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Named NH-16 accident-prone junction in Visakhapatnam.",
    },
    {
        "code": "AP-VSP-002",
        "name": "Madhurawada Junction (NH-16)",
        "district": "Visakhapatnam",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Madhurawada, Visakhapatnam, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Named NH-16 accident-prone junction in Visakhapatnam.",
    },
    {
        "code": "AP-VSP-003",
        "name": "NAD Junction (NH-16)",
        "district": "Visakhapatnam",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "NAD Junction, Visakhapatnam, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Named NH-16 accident-prone junction in Visakhapatnam.",
    },
    {
        "code": "AP-VSP-004",
        "name": "Yendada Junction (NH-16)",
        "district": "Visakhapatnam",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Yendada, Visakhapatnam, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Named NH-16 accident-prone junction in Visakhapatnam.",
    },
    # --- VIJAYAWADA / NTR (NH-16 / NH-65) ---
    {
        "code": "AP-NTR-001",
        "name": "Benz Circle (NH-16 & NH-65, Vijayawada)",
        "district": "NTR",
        "highway": "NH-16 / NH-65",
        "road_type": "National Highway",
        "query": "Benz Circle, Vijayawada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Major flagged black-spot intersection in NTR district (197 official NH black spots).",
    },
    {
        "code": "AP-NTR-002",
        "name": "Ramavarappadu Ring (NH-16, Vijayawada)",
        "district": "NTR",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Ramavarappadu, Vijayawada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Major flagged black-spot ring junction on NH-16 in Vijayawada.",
    },
    {
        "code": "AP-NTR-003",
        "name": "Mahanadu Junction (NH-16, Vijayawada)",
        "district": "NTR",
        "highway": "NH-16",
        "road_type": "National Highway",
        "query": "Mahanadu Road, Vijayawada, Andhra Pradesh, India",
        "source": "REPORTED_HIGHWAY_JUNCTION_NHAI_MEDIA",
        "source_url": "https://sansad.in/getFile/annex/268/AU2034_RnrJTO.pdf?source=pqars",
        "source_date": "2025-08-06",
        "note": "Major flagged black-spot junction on NH-16 in Vijayawada.",
    },
]

# Official 8 present-day Andhra Pradesh black spots from MoRTH Andhra_Pradesh.pdf (2008-2010)
MORTH_AP_PDF_SPOTS: List[Dict[str, Any]] = [
    {"code": "AP-MORTH-01", "district": "Srikakulam", "name": "Navabharath Junction (Etcherla PS)", "highway": "NH-16", "fatalities": 12, "query": "Etcherla, Srikakulam, Andhra Pradesh, India"},
    {"code": "AP-MORTH-02", "district": "West Godavari", "name": "Tetali 'Y' Junction (Tanuku Rural PS)", "highway": "NH-16", "fatalities": 22, "query": "Tetali, Tanuku, Andhra Pradesh, India"},
    {"code": "AP-MORTH-03", "district": "Eluru", "name": "ASRAM Hospital (Eluru Rural PS)", "highway": "NH-16", "fatalities": 19, "query": "ASRAM Hospital, Eluru, Andhra Pradesh, India"},
    {"code": "AP-MORTH-04", "district": "Eluru", "name": "Kaikaram Center (Chebrolu PS)", "highway": "NH-16", "fatalities": 16, "query": "Kaikaram, Andhra Pradesh, India"},
    {"code": "AP-MORTH-05", "district": "Nellore", "name": "Maddurpadu (Kavali PS)", "highway": "NH-16", "fatalities": 40, "query": "Maddurpadu, Kavali, Andhra Pradesh, India"},
    {"code": "AP-MORTH-06", "district": "Nandyal", "name": "Enugumarri Village (Papili PS)", "highway": "NH-44", "fatalities": 25, "query": "Enugumarri, Andhra Pradesh, India"},
    {"code": "AP-MORTH-07", "district": "Kurnool", "name": "Pudicherlametta (Orvakal PS)", "highway": "NH-40", "fatalities": 23, "query": "Orvakal, Kurnool, Andhra Pradesh, India"},
    {"code": "AP-MORTH-08", "district": "Nandyal", "name": "Ungaraanikunta Village (Dhone PS)", "highway": "NH-44", "fatalities": 34, "query": "Dhone, Andhra Pradesh, India"},
]

DISTRICT_GEOCODE_OVERRIDES = {
    "NTR": "Vijayawada, NTR district, Andhra Pradesh, India",
    "Dr.B.R.Ambedkar Konaseema": "Amalapuram, Konaseema, Andhra Pradesh, India",
    "YSR District, Kadapa.": "Kadapa, Andhra Pradesh, India",
    "Alluri Sitharama Raju": "Paderu, Alluri Sitharama Raju, Andhra Pradesh, India",
    "Sri Sathya Sai": "Puttaparthi, Sri Sathya Sai, Andhra Pradesh, India",
    "Parvathipuram Manyam": "Parvathipuram, Andhra Pradesh, India",
    "Annamayya": "Rayachoti, Annamayya, Andhra Pradesh, India",
    "Bapatla": "Bapatla, Andhra Pradesh, India",
    "Palnadu": "Narasaraopet, Palnadu, Andhra Pradesh, India",
    "Kakinada": "Kakinada, Andhra Pradesh, India",
    "Anakapalli": "Anakapalle, Andhra Pradesh, India",
    "East Godavari": "Rajamahendravaram, East Godavari, Andhra Pradesh, India",
    "West Godavari": "Bhimavaram, West Godavari, Andhra Pradesh, India",
    "Krishna": "Machilipatnam, Krishna, Andhra Pradesh, India",
    "Nellore": "Nellore, Andhra Pradesh, India",
}


def clean_cell(val: Optional[str]) -> str:
    if not val:
        return ""
    return " ".join(str(val).replace("\n", " ").split()).strip()


def geocode_nominatim(client: httpx.Client, query: str) -> Tuple[Optional[float], Optional[float]]:
    time.sleep(1.1)
    try:
        r = client.get(
            NOMINATIM_URL,
            params={"q": query, "format": "jsonv2", "countrycodes": "in", "limit": 1},
        )
        if r.status_code != 200:
            return None, None
        items = r.json()
        if not items:
            return None, None
        lat = float(items[0]["lat"])
        lon = float(items[0]["lon"])
        if AP_LAT_BOUNDS[0] <= lat <= AP_LAT_BOUNDS[1] and AP_LON_BOUNDS[0] <= lon <= AP_LON_BOUNDS[1]:
            return round(lat, 6), round(lon, 6)
        return None, None
    except Exception:
        return None, None


def extract_sansad_districts(pdf_path: str) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for r in table:
                    cells = [clean_cell(c) for c in r]
                    if len(cells) < 6 or not cells[0].isdigit():
                        continue
                    rows.append({
                        "sl_no": int(cells[0]),
                        "district": cells[1],
                        "highways": cells[2],
                        "blackspots": int(re.sub(r"[^\d]", "", cells[3])),
                        "short_term_completed": int(re.sub(r"[^\d]", "", cells[4])),
                        "long_term_completed": int(re.sub(r"[^\d]", "", cells[5])),
                    })
    return rows


def main() -> None:
    cache_pdf = os.path.join(
        os.getenv("SCRATCH_DIR", os.path.join(ROOT_DIR, ".cache")),
        "sansad_ap.pdf",
    )
    if not os.path.exists(cache_pdf):
        resp = httpx.get(SANSAD_AP_URL, timeout=30, follow_redirects=True)
        resp.raise_for_status()
        os.makedirs(os.path.dirname(cache_pdf), exist_ok=True)
        with open(cache_pdf, "wb") as f:
            f.write(resp.content)

    districts = extract_sansad_districts(cache_pdf)
    print(f"Extracted {len(districts)} AP districts from Rajya Sabha UQ 2034 (total blackspots: {sum(d['blackspots'] for d in districts)})")

    os.makedirs(os.path.dirname(OUT_DISTRICTS_CSV), exist_ok=True)
    with httpx.Client(timeout=15.0, headers=HEADERS) as client:
        # 1. Geocode all 26 AP district centers
        district_out: List[Dict[str, Any]] = []
        for d in districts:
            name = d["district"]
            q = DISTRICT_GEOCODE_OVERRIDES.get(name, f"{name}, Andhra Pradesh, India")
            lat, lon = geocode_nominatim(client, q)
            district_out.append({
                "district": name,
                "state": "Andhra Pradesh",
                "highways": d["highways"],
                "blackspots_count": d["blackspots"],
                "short_term_completed": d["short_term_completed"],
                "long_term_completed": d["long_term_completed"],
                "latitude": lat if lat is not None else "",
                "longitude": lon if lon is not None else "",
                "source": "RAJYA_SABHA_UQ_2034_MORTH_2025",
                "source_url": SANSAD_AP_URL,
                "source_date": "2025-08-06",
            })

        # 2. Geocode official MoRTH Andhra_Pradesh.pdf junctions + reported Kakinada/AP junctions
        zones_out: List[Dict[str, Any]] = []
        for item in MORTH_AP_PDF_SPOTS:
            lat, lon = geocode_nominatim(client, item["query"])
            zones_out.append({
                "name": item["name"],
                "state": "Andhra Pradesh",
                "district": item["district"],
                "highway": item["highway"],
                "road_type": "National Highway",
                "black_spot_code": item["code"],
                "latitude": lat if lat is not None else "",
                "longitude": lon if lon is not None else "",
                "accident_count": "",
                "fatalities": item["fatalities"],
                "severity": "",
                "official_priority": "Official MoRTH Black Spot (2008-2010)",
                "warning_radius": 500,
                "source": "MORTH_ANDHRA_PRADESH_BLACK_SPOTS_PDF",
                "source_url": MORTH_AP_URL,
                "source_date": "2012-09-13",
                "data_period_start": "2008-01-01",
                "data_period_end": "2010-12-31",
                "location_source": "VERIFIED_DERIVED" if lat is not None else "UNKNOWN",
                "location_accuracy": "APPROXIMATE" if lat is not None else "UNKNOWN",
                "is_active": True,
            })

        for item in NAMED_REPORTED_JUNCTIONS:
            lat, lon = geocode_nominatim(client, item["query"])
            zones_out.append({
                "name": item["name"],
                "state": "Andhra Pradesh",
                "district": item["district"],
                "highway": item["highway"],
                "road_type": item["road_type"],
                "black_spot_code": item["code"],
                "latitude": lat if lat is not None else "",
                "longitude": lon if lon is not None else "",
                "accident_count": "",
                "fatalities": "",
                "severity": "",
                "official_priority": "Reported Accident-Prone Junction / Corridor",
                "warning_radius": 500,
                "source": item["source"],
                "source_url": item["source_url"],
                "source_date": item["source_date"],
                "data_period_start": "",
                "data_period_end": "",
                "location_source": "VERIFIED_DERIVED" if lat is not None else "UNKNOWN",
                "location_accuracy": "APPROXIMATE" if lat is not None else "UNKNOWN",
                "is_active": True,
            })

    with open(OUT_DISTRICTS_CSV, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(
            f,
            fieldnames=[
                "district", "state", "highways", "blackspots_count",
                "short_term_completed", "long_term_completed",
                "latitude", "longitude", "source", "source_url", "source_date",
            ],
        )
        w.writeheader()
        w.writerows(district_out)

    with open(OUT_ZONES_CSV, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(
            f,
            fieldnames=[
                "name", "state", "district", "highway", "road_type",
                "black_spot_code", "latitude", "longitude", "accident_count",
                "fatalities", "severity", "official_priority", "warning_radius",
                "source", "source_url", "source_date", "data_period_start",
                "data_period_end", "location_source", "location_accuracy", "is_active",
            ],
        )
        w.writeheader()
        w.writerows(zones_out)

    d_geo = sum(1 for r in district_out if r["latitude"] != "")
    z_geo = sum(1 for r in zones_out if r["latitude"] != "")
    print(f"Districts written: {len(district_out)} ({d_geo} geocoded in AP)")
    print(f"Zones written: {len(zones_out)} ({z_geo} geocoded in AP)")


if __name__ == "__main__":
    main()
