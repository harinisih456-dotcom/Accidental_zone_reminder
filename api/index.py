import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.database.supabase import (
    get_storage_mode,
    is_persistent_storage,
    is_supabase_configured,
)
from api.routes import accidents, demo, routing, zones
from api.services.accident_record_service import (
    AccidentRecordService,
    InMemoryAccidentRecordStore,
)
from api.services.data_service import DataService, InMemoryZoneStore


@asynccontextmanager
async def lifespan(app: FastAPI):
    data_raw_dir = os.path.join(
        os.path.dirname(os.path.dirname(__file__)),
        "data",
        "raw",
    )

    if is_supabase_configured():
        print("[Storage] Supabase configured — serving persistent database tables.")
    else:
        print(
            "[Storage] WARNING: Supabase credentials not configured. "
            "Using temporary IN_MEMORY_FALLBACK store (data resets on restart)."
        )

        # 1. Load unified All-India + Andhra Pradesh & Kakinada verified black-spot dataset first
        # (falls back to AP-only or MH/PB CSVs if unified file is absent).
        if not InMemoryZoneStore.get_zones():
            official_dir = os.path.join(
                os.path.dirname(os.path.dirname(__file__)),
                "data",
                "official",
            )
            all_india_csv = os.path.join(official_dir, "all_india_accident_zones.csv")
            ap_official_csv = os.path.join(official_dir, "andhra_pradesh_accident_zones.csv")
            multi_state_csv = os.path.join(official_dir, "india_official_black_spots.csv")
            if os.path.exists(all_india_csv):
                zones_csv = all_india_csv
            elif os.path.exists(ap_official_csv):
                zones_csv = ap_official_csv
            elif os.path.exists(multi_state_csv):
                zones_csv = multi_state_csv
            else:
                zones_csv = os.path.join(data_raw_dir, "accident_zones_2024_normalized.csv")
            if os.path.exists(zones_csv):
                try:
                    service = DataService()
                    records, issues = service.load_and_process_csv(zones_csv)
                    InMemoryZoneStore.upsert_zones(records)
                    print(
                        f"[Data Module] Loaded {len(records)} official accident-zone "
                        f"records from {os.path.basename(zones_csv)}."
                    )
                    if issues:
                        print(
                            f"[Data Module] Zone validation issues found: {len(issues)}"
                        )
                except Exception as e:
                    print(f"[Warning] Could not load accident-zone data: {e}")
            else:
                print(f"[Warning] Official dataset not found: {zones_csv}")

    yield


# ── CORS allowed origins ────────────────────────────────────────────────────
# In production, ALLOWED_ORIGINS should be set to your Vercel frontend URL.
# Example: ALLOWED_ORIGINS=https://accidentalzonereminder-frontend.vercel.app
_raw_origins = os.getenv("ALLOWED_ORIGINS", "")

_allowed_origins: list[str] = []

if _raw_origins.strip():
    _allowed_origins = [
        o.strip().rstrip("/") for o in _raw_origins.split(",") if o.strip()
    ]

# Ensure the known production frontend & local development origins are allowed
_default_origins = [
    "https://accidentalzonereminder-frontend.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
]

for _origin in _default_origins:
    if _origin not in _allowed_origins:
        _allowed_origins.append(_origin)


app = FastAPI(
    title="Accidental Zone Reminder System API",
    description=(
        "Backend API for accident-prone zone data, individual accident records, "
        "hotspot aggregation, GPS monitoring, analysis, and demo safety alerts."
    ),
    version="1.1.0",
    lifespan=lifespan,
)


# CORS — restrict to known origins in production
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)


# Verified official accident-zone routes
app.include_router(zones.router)

# Real OSRM/Nominatim routing & black-spot corridor analysis routes
app.include_router(routing.router)

# Individual accident records, hotspot clustering & analytics routes
app.include_router(accidents.router)

# Demo GPS-zone routes (explicitly isolated demo endpoint)
app.include_router(demo.router)


@app.get("/")
def root():
    return {
        "name": "Accidental Zone Reminder System API",
        "service": "Accidental Zone Reminder API",
        "module": "DATA_MODULE",
        "status": "online",
        "version": "1.1.0",
        "storage_mode": get_storage_mode(),
        "persistent": is_persistent_storage(),
    }


def _health_payload():
    return {
        "status": "healthy",
        "service": "accidental-zone-reminder-api",
        "storage_mode": get_storage_mode(),
        "persistent": is_persistent_storage(),
        "fallback_zone_count": len(InMemoryZoneStore.get_zones()),
        "fallback_accident_record_count": InMemoryAccidentRecordStore.count(),
    }


@app.get("/health")
def health():
    return _health_payload()


@app.get("/api/health")
def api_health():
    return _health_payload()