"""FastAPI service for the PakWheels used-car price estimator."""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "model_pipeline.joblib"
METADATA_PATH = ARTIFACTS_DIR / "model_metadata.json"

VALID_FUELS = {"Petrol", "Hybrid", "Diesel", "PHEV", "Electric", "CNG", "LPG"}
VALID_TRANSMISSIONS = {"Automatic", "Manual"}


def load_artifacts(app_instance: FastAPI) -> None:
    """Load trained pipeline and metadata once at startup."""
    if not MODEL_PATH.exists() or not METADATA_PATH.exists():
        raise RuntimeError(
            "Model artifacts not found. Run 'python train.py' inside backend/ first."
        )
    app_instance.state.pipeline = joblib.load(MODEL_PATH)
    app_instance.state.metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))


@asynccontextmanager
async def lifespan(app_instance: FastAPI):
    load_artifacts(app_instance)
    yield


def get_allowed_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


app = FastAPI(
    title="PakWheels Used-Car Price Estimator API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_origin_regex=os.getenv("CORS_ORIGIN_REGEX", r"https://.*\.vercel\.app"),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class PredictionRequest(BaseModel):
    brand: str = Field(..., min_length=1, max_length=60, description="Car manufacturer")
    model: str = Field(..., min_length=1, max_length=80, description="Car model name")
    year: int = Field(..., ge=1985, le=2026, description="Manufacturing year (1985-2026)")
    mileage_km: float = Field(..., ge=0, le=500_000, description="Odometer reading in km (0-500,000)")
    fuel_type: str = Field(..., description="Fuel type")
    transmission: str = Field(..., description="Transmission type (Automatic or Manual)")

    @field_validator("brand", "model")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank or whitespace only.")
        return cleaned

    @field_validator("fuel_type")
    @classmethod
    def check_fuel_type(cls, value: str) -> str:
        cleaned = value.strip()
        lookup = {item.lower(): item for item in VALID_FUELS}
        if cleaned.lower() not in lookup:
            raise ValueError(f"Fuel type must be one of: {', '.join(sorted(VALID_FUELS))}.")
        return lookup[cleaned.lower()]

    @field_validator("transmission")
    @classmethod
    def check_transmission(cls, value: str) -> str:
        cleaned = value.strip()
        lookup = {item.lower(): item for item in VALID_TRANSMISSIONS}
        if cleaned.lower() not in lookup:
            raise ValueError("Transmission must be Automatic or Manual.")
        return lookup[cleaned.lower()]


@app.get("/health")
def health():
    metadata = getattr(app.state, "metadata", None)
    pipeline = getattr(app.state, "pipeline", None)
    if metadata is None or pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded yet.")
    return {
        "status": "ok",
        "model_loaded": True,
        "selected_model": metadata["selected_model"],
    }


@app.get("/options")
def options():
    metadata = app.state.metadata
    opts = metadata["options"]
    return {
        **opts,
        "condition_substitute": {
            "field": "transmission",
            "label": "Transmission",
            "note": metadata["dataset"]["condition_substitute"]["reason"],
        },
    }


@app.get("/insights")
def insights():
    metadata = app.state.metadata
    return {
        "selected_model": metadata["selected_model"],
        "test_metrics": metadata["test_metrics"],
        "model_comparisons": metadata["model_comparisons"],
        "feature_importance": metadata["feature_importance"],
        "dataset": metadata["dataset"],
        "cleaning": metadata["cleaning"],
        "split": metadata["split"],
    }


def validate_model_combination(metadata: dict, payload: PredictionRequest) -> None:
    """Reject fuel + transmission pairs that never occur for a known brand and model."""
    combos = (
        metadata.get("options", {})
        .get("valid_combinations", {})
        .get(payload.brand, {})
        .get(payload.model)
    )
    if not combos:
        return

    chosen = {"fuel_type": payload.fuel_type, "transmission": payload.transmission}
    if chosen not in combos:
        allowed = ", ".join(f"{item['fuel_type']} ({item['transmission']})" for item in combos)
        raise HTTPException(
            status_code=422,
            detail=(
                f"{payload.fuel_type} with {payload.transmission} is not available for "
                f"{payload.brand} {payload.model}. Valid options: {allowed}."
            ),
        )


@app.post("/predict")
def predict(payload: PredictionRequest):
    pipeline = app.state.pipeline
    metadata = app.state.metadata
    validate_model_combination(metadata, payload)

    features = pd.DataFrame(
        [
            {
                "brand": payload.brand,
                "model": payload.model,
                "year": payload.year,
                "mileage_km": payload.mileage_km,
                "fuel_type": payload.fuel_type,
                "transmission": payload.transmission,
            }
        ]
    )

    predicted_raw = float(pipeline.predict(features)[0])
    predicted_pkr = max(100_000, int(round(predicted_raw, -3)))
    mae_pkr = float(metadata["test_metrics"]["mae_pkr"])

    lower_bound_pkr = max(100_000, int(round(predicted_pkr - mae_pkr, -3)))
    upper_bound_pkr = int(round(predicted_pkr + mae_pkr, -3))

    return {
        "predicted_price_pkr": predicted_pkr,
        "lower_bound_pkr": lower_bound_pkr,
        "upper_bound_pkr": upper_bound_pkr,
        "typical_error_mae_pkr": round(mae_pkr),
        "is_estimate": True,
        "disclaimer": (
            "Estimated market value from PakWheels listings. Actual price varies with "
            "body paint, engine health, and inspection report."
        ),
        "input": payload.model_dump(),
    }
