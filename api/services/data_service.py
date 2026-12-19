"""Data processing and CSV import service powered by pandas and numpy.

Performs robust validation, data hygiene, duplicate removal, coordinate range checking,
and record preparation for database storage.
"""

import math
import os
import re
import uuid
from typing import Any, Dict, List, Optional, Tuple
import numpy as np
import pandas as pd

from api.database.supabase import get_supabase_client, is_supabase_configured

# Standard permissible values
VALID_LOCATION_SOURCES = {"OFFICIAL", "VERIFIED_DERIVED", "UNKNOWN"}
VALID_LOCATION_ACCURACIES = {"EXACT", "APPROXIMATE", "UNKNOWN"}

REQUIRED_COLUMNS = ["name", "state", "district", "source"]

OPTIONAL_COLUMNS = [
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
    "source_url",
    "source_date",
    "data_period_start",
    "data_period_end",
    "location_source",
    "location_accuracy",
    "is_active",
]


class InMemoryZoneStore:
    """In-memory cache for local development and testing when Supabase credentials are not configured."""
    _zones: List[Dict[str, Any]] = []

    @classmethod
    def _zone_key(cls, zone: Dict[str, Any]) -> Tuple[Any, ...]:
        code = zone.get("black_spot_code")
        if code:
            return ("code", str(code).strip().lower())
        return (
            "loc",
            str(zone.get("name") or "").strip().lower(),
            str(zone.get("state") or "").strip().lower(),
            str(zone.get("district") or "").strip().lower(),
            str(zone.get("highway") or "").strip().lower(),
        )

    @classmethod
    def set_zones(cls, zones: List[Dict[str, Any]]) -> None:
        """Replace all in-memory zones (intended for controlled startup or test setup only)."""
        cls._zones = list(zones)

    @classmethod
    def upsert_zones(cls, zones: List[Dict[str, Any]]) -> Tuple[int, int]:
        """Safely merge zones without overwriting unrelated existing records.

        Returns:
            Tuple of (inserted_count, updated_count)
        """
        index_by_key = {cls._zone_key(z): idx for idx, z in enumerate(cls._zones)}
        inserted = 0
        updated = 0
        for zone in zones:
            key = cls._zone_key(zone)
            if key in index_by_key:
                existing = cls._zones[index_by_key[key]]
                merged = dict(existing)
                merged.update(zone)
                # Preserve existing ID on update for reference stability
                if existing.get("id"):
                    merged["id"] = existing["id"]
                cls._zones[index_by_key[key]] = merged
                updated += 1
            else:
                cls._zones.append(dict(zone))
                index_by_key[key] = len(cls._zones) - 1
                inserted += 1
        return inserted, updated

    @classmethod
    def get_zones(cls) -> List[Dict[str, Any]]:
        return list(cls._zones)

    @classmethod
    def clear(cls) -> None:
        cls._zones = []


class DataService:
    """Service handling accident zone data ingestion, cleaning, and validation."""

    def __init__(self):
        self.supabase = get_supabase_client()

    @staticmethod
    def read_csv(file_path: str) -> pd.DataFrame:
        """Reads CSV file with encoding fallbacks and whitespace stripping."""
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"CSV file not found at: {file_path}")

        try:
            # Try UTF-8 first, fallback to latin-1 for government legacy exports if needed
            try:
                df = pd.read_csv(file_path, encoding="utf-8")
            except UnicodeDecodeError:
                df = pd.read_csv(file_path, encoding="latin-1")
        except Exception as exc:
            raise ValueError(f"Failed to read CSV file: {exc}") from exc

        # Strip whitespace from column headers
        df.columns = [str(col).strip() for col in df.columns]
        return df

    @staticmethod
    def validate_columns(df: pd.DataFrame) -> List[str]:
        """Checks for presence of required columns."""
        missing = [col for col in REQUIRED_COLUMNS if col not in df.columns]
        return missing

    @staticmethod
    def normalize_text_field(value: Any) -> Optional[str]:
        """Trims whitespace and converts empty/nan representations to None."""
        if value is None or pd.isna(value):
            return None
        text = str(value).strip()
        if text == "" or text.lower() in {"nan", "none", "null", "n/a", "na"}:
            return None
        return text

    @staticmethod
    def normalize_name_casing(text: Optional[str]) -> Optional[str]:
        """Normalizes state and district names cleanly."""
        if not text:
            return None
        # Clean multiple whitespaces
        cleaned = " ".join(text.split())
        return cleaned.title()

    def process_dataframe(
        self, df: pd.DataFrame
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """Cleans, normalizes, deduplicates, and validates the DataFrame.
        
        Returns:
            Tuple of (clean_records, validation_issues)
        """
        missing_cols = self.validate_columns(df)
        if missing_cols:
            raise ValueError(f"Missing required columns in CSV: {', '.join(missing_cols)}")

        # Ensure all expected columns exist
        working_df = df.copy()
        for col in OPTIONAL_COLUMNS:
            if col not in working_df.columns:
                working_df[col] = None

        validation_issues: List[Dict[str, Any]] = []

        # 1. Clean string fields
        string_cols = [
            "name", "state", "district", "highway", "road_type",
            "black_spot_code", "severity", "official_priority",
            "source", "source_url", "source_date",
            "data_period_start", "data_period_end",
            "location_source", "location_accuracy"
        ]
        for col in string_cols:
            working_df[col] = working_df[col].apply(self.normalize_text_field)

        # Normalize State & District
        working_df["state"] = working_df["state"].apply(self.normalize_name_casing)
        working_df["district"] = working_df["district"].apply(self.normalize_name_casing)

        # 2. Check for missing required values row by row
        for idx, row in working_df.iterrows():
            row_num = idx + 2  # Accounting for 1-based index + header row
            for req in REQUIRED_COLUMNS:
                if not row[req]:
                    validation_issues.append({
                        "row": row_num,
                        "field": req,
                        "type": "MISSING_REQUIRED_FIELD",
                        "message": f"Row {row_num}: Required field '{req}' is empty."
                    })

        # Filter out rows missing required fields
        valid_mask = (
            working_df["name"].notna()
            & working_df["state"].notna()
            & working_df["district"].notna()
            & working_df["source"].notna()
        )
        working_df = working_df[valid_mask].copy()

        # 3. Handle duplicate records
        # Check by black_spot_code if present
        code_mask = working_df["black_spot_code"].notna()
        duplicates_by_code = working_df[code_mask].duplicated(subset=["black_spot_code"], keep="first")
        if duplicates_by_code.any():
            dup_indices = working_df[code_mask][duplicates_by_code].index
            for dup_idx in dup_indices:
                code_val = working_df.loc[dup_idx, "black_spot_code"]
                validation_issues.append({
                    "row": dup_idx + 2,
                    "field": "black_spot_code",
                    "type": "DUPLICATE_BLACK_SPOT_CODE",
                    "message": f"Row {dup_idx + 2}: Duplicate black_spot_code '{code_val}' detected and removed."
                })
            working_df = working_df.drop(index=dup_indices)

        # Check secondary duplicates on (name, state, district, highway) ONLY when
        # black_spot_code is absent, so distinct official black-spot IDs sharing a
        # location label (e.g., PB-SBS-1618-003 vs PB-SBS-1618-004 ~370 m apart) are preserved.
        uncoded_mask = working_df["black_spot_code"].isna()
        dup_names = working_df[uncoded_mask].duplicated(
            subset=["name", "state", "district", "highway"], keep="first"
        )
        if dup_names.any():
            dup_indices = working_df[uncoded_mask][dup_names].index
            for dup_idx in dup_indices:
                name_val = working_df.loc[dup_idx, "name"]
                validation_issues.append({
                    "row": dup_idx + 2,
                    "field": "name",
                    "type": "DUPLICATE_LOCATION",
                    "message": f"Row {dup_idx + 2}: Duplicate location '{name_val}' detected and removed."
                })
            working_df = working_df.drop(index=dup_indices)

        # 4. Numeric fields conversion with numpy / pandas
        numeric_int_cols = ["accident_count", "fatalities", "warning_radius"]
        for col in numeric_int_cols:
            working_df[col] = pd.to_numeric(working_df[col], errors="coerce")

        # Set default warning_radius if empty or invalid
        working_df["warning_radius"] = working_df["warning_radius"].apply(
            lambda v: int(v) if pd.notna(v) and v > 0 else 500
        )

        # 5. Latitude & Longitude validation
        working_df["latitude"] = pd.to_numeric(working_df["latitude"], errors="coerce")
        working_df["longitude"] = pd.to_numeric(working_df["longitude"], errors="coerce")

        # Validate range using NumPy array checks
        lat_values = working_df["latitude"].to_numpy()
        lon_values = working_df["longitude"].to_numpy()

        # Latitude must be [-90, 90]
        invalid_lat = np.where(
            ~np.isnan(lat_values) & ((lat_values < -90.0) | (lat_values > 90.0))
        )[0]
        for pos in invalid_lat:
            row_idx = working_df.index[pos]
            bad_lat = working_df.loc[row_idx, "latitude"]
            validation_issues.append({
                "row": row_idx + 2,
                "field": "latitude",
                "type": "INVALID_COORDINATE_RANGE",
                "message": f"Row {row_idx + 2}: Latitude {bad_lat} out of range [-90, 90]. Reset to NULL."
            })
            working_df.loc[row_idx, "latitude"] = np.nan

        # Longitude must be [-180, 180]
        invalid_lon = np.where(
            ~np.isnan(lon_values) & ((lon_values < -180.0) | (lon_values > 180.0))
        )[0]
        for pos in invalid_lon:
            row_idx = working_df.index[pos]
            bad_lon = working_df.loc[row_idx, "longitude"]
            validation_issues.append({
                "row": row_idx + 2,
                "field": "longitude",
                "type": "INVALID_COORDINATE_RANGE",
                "message": f"Row {row_idx + 2}: Longitude {bad_lon} out of range [-180, 180]. Reset to NULL."
            })
            working_df.loc[row_idx, "longitude"] = np.nan

        # 6. Normalize location_source & location_accuracy enums
        def sanitize_enum(val: Optional[str], valid_set: set, default: str) -> str:
            if not val:
                return default
            val_upper = str(val).upper().strip()
            return val_upper if val_upper in valid_set else default

        working_df["location_source"] = working_df["location_source"].apply(
            lambda v: sanitize_enum(v, VALID_LOCATION_SOURCES, "UNKNOWN")
        )
        working_df["location_accuracy"] = working_df["location_accuracy"].apply(
            lambda v: sanitize_enum(v, VALID_LOCATION_ACCURACIES, "UNKNOWN")
        )

        # 7. Normalize is_active
        def sanitize_bool(val: Any) -> bool:
            if val is None or pd.isna(val):
                return True
            if isinstance(val, bool):
                return val
            val_str = str(val).strip().lower()
            return val_str not in {"false", "0", "no", "inactive"}

        working_df["is_active"] = working_df["is_active"].apply(sanitize_bool)

        # 7b. Validate ISO date fields (YYYY-MM-DD) for PostgreSQL DATE compatibility
        iso_date_re = re.compile(r"^\d{4}-\d{2}-\d{2}$")
        for date_col in ("source_date", "data_period_start", "data_period_end"):
            for row_idx in working_df.index:
                val = working_df.loc[row_idx, date_col]
                if pd.notna(val) and not iso_date_re.match(str(val)):
                    validation_issues.append({
                        "row": int(row_idx) + 2,
                        "field": date_col,
                        "type": "INVALID_DATE_FORMAT",
                        "message": (
                            f"Row {int(row_idx) + 2}: '{date_col}' value '{val}' is not "
                            f"YYYY-MM-DD. Reset to NULL instead of fabricating a calendar date."
                        ),
                    })
                    working_df.loc[row_idx, date_col] = None

        # 8. Convert to list of sanitized dictionaries (replace np.nan with None)
        clean_records: List[Dict[str, Any]] = []
        for _, row in working_df.iterrows():
            record = {
                "id": str(uuid.uuid4()),
                "name": row["name"],
                "state": row["state"],
                "district": row["district"],
                "highway": str(row["highway"]) if pd.notna(row["highway"]) else None,
                "road_type": str(row["road_type"]) if pd.notna(row["road_type"]) else None,
                "black_spot_code": str(row["black_spot_code"]) if pd.notna(row["black_spot_code"]) else None,
                "latitude": float(row["latitude"]) if pd.notna(row["latitude"]) else None,
                "longitude": float(row["longitude"]) if pd.notna(row["longitude"]) else None,
                "accident_count": int(row["accident_count"]) if pd.notna(row["accident_count"]) else None,
                "fatalities": int(row["fatalities"]) if pd.notna(row["fatalities"]) else None,
                "severity": str(row["severity"]) if pd.notna(row["severity"]) else None,
                "official_priority": str(row["official_priority"]) if pd.notna(row["official_priority"]) else None,
                "warning_radius": int(row["warning_radius"]),
                "source": str(row["source"]) if pd.notna(row["source"]) else "",
                "source_url": str(row["source_url"]) if pd.notna(row["source_url"]) else None,
                "source_date": row["source_date"] if pd.notna(row["source_date"]) else None,
                "data_period_start": row["data_period_start"] if pd.notna(row["data_period_start"]) else None,
                "data_period_end": row["data_period_end"] if pd.notna(row["data_period_end"]) else None,
                "location_source": row["location_source"],
                "location_accuracy": row["location_accuracy"],
                "is_active": row["is_active"],
            }
            clean_records.append(record)

        return clean_records, validation_issues

    def load_and_process_csv(
        self, file_path: str
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """Convenience method to read and process a CSV file."""
        df = self.read_csv(file_path)
        return self.process_dataframe(df)

    def import_records(
        self, records: List[Dict[str, Any]], replace: bool = False
    ) -> Dict[str, Any]:
        """Safely upserts/merges accident zone records into Supabase or in-memory store.

        By default (replace=False), existing records are preserved and never wiped.
        """
        if not records:
            return {"inserted": 0, "updated": 0, "status": "NO_RECORDS"}

        if is_supabase_configured() and self.supabase:
            try:
                # Upsert safely by black_spot_code when present, otherwise insert
                with_code = [r for r in records if r.get("black_spot_code")]
                without_code = [r for r in records if not r.get("black_spot_code")]
                if with_code:
                    self.supabase.table("accident_zones").upsert(
                        with_code, on_conflict="black_spot_code"
                    ).execute()
                if without_code:
                    self.supabase.table("accident_zones").insert(without_code).execute()
                return {
                    "inserted": len(records),
                    "target": "SUPABASE",
                    "persistent": True,
                    "status": "SUCCESS",
                }
            except Exception as exc:
                raise RuntimeError(f"Database insertion failed: {exc}") from exc
        else:
            if replace:
                InMemoryZoneStore.set_zones(records)
                return {
                    "inserted": len(records),
                    "updated": 0,
                    "total": len(InMemoryZoneStore.get_zones()),
                    "target": "IN_MEMORY_FALLBACK",
                    "persistent": False,
                    "status": "SUCCESS",
                    "note": (
                        "WARNING: Supabase credentials not configured. "
                        "Data is stored in temporary in-memory fallback and will NOT persist across restarts."
                    ),
                }

            inserted, updated = InMemoryZoneStore.upsert_zones(records)
            return {
                "inserted": inserted,
                "updated": updated,
                "total": len(InMemoryZoneStore.get_zones()),
                "target": "IN_MEMORY_FALLBACK",
                "persistent": False,
                "status": "SUCCESS",
                "note": (
                    "WARNING: Supabase credentials not configured. "
                    "Merged into temporary in-memory fallback store without replacing existing zones. "
                    "Data will NOT persist across restarts."
                ),
            }


if __name__ == "__main__":
    import sys
    import json

    if len(sys.argv) < 2:
        print("Usage: python -m api.services.data_service <path_to_csv>")
        sys.exit(1)

    csv_path = sys.argv[1]
    service = DataService()
    print(f"Reading and validating: {csv_path}")
    records, issues = service.load_and_process_csv(csv_path)

    print(f"Validation complete. Valid records: {len(records)}, Issues found: {len(issues)}")
    if issues:
        print("Validation Issues:")
        for issue in issues[:10]:
            print(f"  [{issue['type']}] {issue['message']}")
        if len(issues) > 10:
            print(f"  ...and {len(issues) - 10} more issues.")

    result = service.import_records(records)
    print(f"Import result: {json.dumps(result, indent=2)}")
