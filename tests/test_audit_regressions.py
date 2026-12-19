"""Regression tests for data provenance, honesty, and schema compatibility."""

import os

import pandas as pd
from fastapi.testclient import TestClient

from api.index import app
from api.services.accident_record_service import (
    AccidentRecordService,
    InMemoryAccidentRecordStore,
)
from api.services.data_service import DataService, InMemoryZoneStore

ROOT_DIR = os.path.dirname(os.path.dirname(__file__))
ZONES_2024_CSV = os.path.join(
    ROOT_DIR, "data", "raw", "accident_zones_2024_normalized.csv"
)
SYNTHETIC_100_CSV = os.path.join(
    ROOT_DIR, "data", "raw", "india_road_accidents_dummy_100_no_source.csv"
)

client = TestClient(app)


def test_health_reports_non_persistent_fallback_without_supabase():
    InMemoryZoneStore.clear()
    InMemoryAccidentRecordStore.clear()
    res = client.get("/api/health")
    assert res.status_code == 200
    payload = res.json()
    assert payload["status"] == "healthy"
    assert payload["storage_mode"] == "IN_MEMORY_FALLBACK"
    assert payload["persistent"] is False


def test_2024_dataset_has_zero_gps_and_nullifies_bare_year_dates():
    service = DataService()
    records, issues = service.load_and_process_csv(ZONES_2024_CSV)

    assert len(records) == 74
    assert all(r["latitude"] is None and r["longitude"] is None for r in records)
    assert all(r["source_date"] is None for r in records)
    assert all(r["data_period_start"] is None for r in records)
    assert all(r["data_period_end"] is None for r in records)

    date_issues = [i for i in issues if i["type"] == "INVALID_DATE_FORMAT"]
    assert len(date_issues) == 74 * 3


def test_valid_iso_dates_preserved_by_data_service():
    service = DataService()
    df = pd.DataFrame(
        {
            "name": ["Iso Date Spot"],
            "state": ["Haryana"],
            "district": ["Gurugram"],
            "source": ["MORTH_BLACK_SPOT"],
            "source_date": ["2024-03-31"],
            "data_period_start": ["2021-01-01"],
            "data_period_end": ["2023-12-31"],
        }
    )
    records, issues = service.process_dataframe(df)
    assert len(records) == 1
    assert records[0]["source_date"] == "2024-03-31"
    assert records[0]["data_period_start"] == "2021-01-01"
    assert records[0]["data_period_end"] == "2023-12-31"
    assert len(issues) == 0


def test_synthetic_100_records_strictly_tagged_synthetic():
    service = AccidentRecordService()
    records, issues = service.load_and_process_csv(SYNTHETIC_100_CSV)
    assert len(records) == 100
    assert len(issues) == 0
    assert all(r["is_synthetic"] is True for r in records)
    assert all(r["record_status"] == "SYNTHETIC_DEMO_DATA" for r in records)


def test_demo_zones_endpoint_exposes_demo_provenance():
    res = client.get("/api/demo-zones")
    assert res.status_code == 200
    data = res.json()
    assert data["demo"] is True
    assert "DEMO ONLY" in data["source"]
    assert data["count"] == 5
    assert all(z["is_demo"] is True for z in data["zones"])
