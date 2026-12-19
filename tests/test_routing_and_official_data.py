"""Tests for Andhra Pradesh / Kakinada focused dataset, official .gov.in files, and route corridor logic."""

import os

from fastapi.testclient import TestClient

from api.index import app
from api.routes.routing import _point_to_segment_distance_meters
from api.services.accident_record_service import InMemoryAccidentRecordStore
from api.services.data_service import DataService, InMemoryZoneStore

ROOT_DIR = os.path.dirname(os.path.dirname(__file__))
OFFICIAL_CSV = os.path.join(
    ROOT_DIR, "data", "official", "india_official_black_spots.csv"
)
AP_ZONES_CSV = os.path.join(
    ROOT_DIR, "data", "official", "andhra_pradesh_accident_zones.csv"
)


def test_official_gov_in_dataset_loads_verified_gps_spots():
    assert os.path.exists(OFFICIAL_CSV)
    service = DataService()
    records, _ = service.load_and_process_csv(OFFICIAL_CSV)
    assert len(records) >= 800
    with_gps = [
        r for r in records if r["latitude"] is not None and r["longitude"] is not None
    ]
    assert len(with_gps) >= 600
    assert all(-90.0 <= r["latitude"] <= 90.0 for r in with_gps)
    assert all(-180.0 <= r["longitude"] <= 180.0 for r in with_gps)
    assert all(r["location_source"] == "OFFICIAL" for r in with_gps)


def test_ap_kakinada_dataset_bounds_and_provenance():
    assert os.path.exists(AP_ZONES_CSV)
    service = DataService()
    records, _ = service.load_and_process_csv(AP_ZONES_CSV)
    assert len(records) == 120
    with_gps = [
        r for r in records if r["latitude"] is not None and r["longitude"] is not None
    ]
    assert len(with_gps) == 106
    assert all(12.5 <= r["latitude"] <= 19.3 for r in with_gps)
    assert all(76.7 <= r["longitude"] <= 84.9 for r in with_gps)
    assert all(r["location_source"] == "VERIFIED_DERIVED" for r in with_gps)
    assert all(r["state"] == "Andhra Pradesh" for r in records)
    kakinada = [r for r in with_gps if r["district"] == "Kakinada"]
    assert len(kakinada) == 17  # 16 reported + official NHAI AP-(02)-080 Chepuru (Tuni)


def test_lifespan_loads_all_india_plus_ap_districts_endpoint():
    InMemoryZoneStore.clear()
    InMemoryAccidentRecordStore.clear()
    with TestClient(app) as client:
        stats = client.get("/api/zones/stats").json()
        assert stats["total_zones"] == 1198
        assert stats["zones_with_coordinates"] == 943
        assert "Andhra Pradesh" in stats["states_represented"]
        assert "Maharashtra" in stats["states_represented"]
        assert "Punjab" in stats["states_represented"]
        assert "Tamil Nadu" in stats["states_represented"]
        assert "Bihar" in stats["states_represented"]
        assert "West Bengal" in stats["states_represented"]
        assert "Kerala" in stats["states_represented"]
        assert "Jammu And Kashmir" in stats["states_represented"]
        assert "Meghalaya" in stats["states_represented"]
        assert stats["states_count"] == 16

        # Regression: /api/zones?limit=1500 must serialize cleanly without NaN Pydantic errors
        # and distinct official black_spot_codes sharing a name must both be preserved.
        all_resp = client.get("/api/zones?limit=1500&offset=0")
        assert all_resp.status_code == 200
        zones = all_resp.json()["zones"]
        assert len(zones) == stats["total_zones"]
        codes = {z.get("black_spot_code") for z in zones}
        assert "PB-SBS-1618-003" in codes
        assert "PB-SBS-1618-004" in codes

        # Synthetic dummy accident records must NOT be auto-loaded at startup
        acc_stats = client.get("/api/accidents/stats").json()
        assert acc_stats["total_records"] == 0

        # Official Rajya Sabha UQ 2034 26-district endpoint
        ap_dist = client.get("/api/zones/ap-districts").json()
        assert ap_dist["total_districts"] == 26
        assert ap_dist["total_blackspots"] == 1247
        assert ap_dist["kakinada_count"] == 34
        mapped_dist = [
            d for d in ap_dist["districts"]
            if d["latitude"] is not None and d["longitude"] is not None
        ]
        assert len(mapped_dist) == 26
        assert all(12.5 <= d["latitude"] <= 19.3 for d in mapped_dist)
        assert all(76.7 <= d["longitude"] <= 84.9 for d in mapped_dist)
        anakapalli = next(d for d in mapped_dist if d["district"] == "Anakapalli")
        assert 17.5 <= anakapalli["latitude"] <= 17.9

        morth = client.get("/api/zones/morth-2024-summary").json()
        assert morth["total"] == 74


def test_point_to_segment_distance_detects_kakinada_corridor_accurately():
    # Vadisaleru (17.088492, 81.951635) lies directly between Rangampeta (17.083582, 81.984992) and Rajanagaram (17.08354, 81.904794)
    dist_near, _, _, _ = _point_to_segment_distance_meters(
        17.088492, 81.951635, 17.083582, 81.984992, 17.08354, 81.904794
    )
    assert dist_near < 600.0

    # Visakhapatnam (17.693553, 83.29213) is >120 km away
    dist_far, _, _, _ = _point_to_segment_distance_meters(
        17.693553, 83.29213, 17.083582, 81.984992, 17.08354, 81.904794
    )
    assert dist_far > 120000.0
