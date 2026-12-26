"""Endpoint tests for the PakWheels used-car price estimator API."""

from fastapi.testclient import TestClient

from app import app


def test_health_endpoint():
    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ok"
        assert body["model_loaded"] is True
        assert body["selected_model"]


def test_options_endpoint():
    with TestClient(app) as client:
        response = client.get("/options")
        assert response.status_code == 200
        body = response.json()
        assert "Toyota" in body["brands"]
        assert "Corolla" in body["models_by_brand"]["Toyota"]
        assert "Petrol" in body["fuel_types"]
        assert body["transmissions"] == ["Automatic", "Manual"]
        assert "valid_combinations" in body
        assert {"fuel_type": "Hybrid", "transmission": "Automatic"} in body["valid_combinations"]["Toyota"]["Prius"]


def test_insights_endpoint():
    with TestClient(app) as client:
        response = client.get("/insights")
        assert response.status_code == 200
        body = response.json()
        assert "test_metrics" in body
        assert body["test_metrics"]["r2"] > 0.8
        assert len(body["feature_importance"]) == 6
        assert len(body["model_comparisons"]) == 4


def test_predict_valid_car():
    with TestClient(app) as client:
        response = client.post(
            "/predict",
            json={
                "brand": "Toyota",
                "model": "Corolla",
                "year": 2020,
                "mileage_km": 65000,
                "fuel_type": "Petrol",
                "transmission": "Automatic",
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert body["is_estimate"] is True
        assert body["predicted_price_pkr"] > 1_000_000
        assert body["lower_bound_pkr"] < body["predicted_price_pkr"] < body["upper_bound_pkr"]


def test_predict_handles_unknown_brand_and_model_safely():
    with TestClient(app) as client:
        response = client.post(
            "/predict",
            json={
                "brand": "UnknownBrand",
                "model": "MysteryModel",
                "year": 2021,
                "mileage_km": 35000,
                "fuel_type": "petrol",
                "transmission": "manual",
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert body["predicted_price_pkr"] >= 100_000
        assert body["input"]["fuel_type"] == "Petrol"
        assert body["input"]["transmission"] == "Manual"


def test_predict_rejects_invalid_inputs():
    with TestClient(app) as client:
        bad_year = client.post(
            "/predict",
            json={
                "brand": "Honda",
                "model": "Civic",
                "year": 1950,
                "mileage_km": 50000,
                "fuel_type": "Petrol",
                "transmission": "Automatic",
            },
        )
        assert bad_year.status_code == 422

        bad_mileage = client.post(
            "/predict",
            json={
                "brand": "Honda",
                "model": "Civic",
                "year": 2020,
                "mileage_km": -500,
                "fuel_type": "Petrol",
                "transmission": "Automatic",
            },
        )
        assert bad_mileage.status_code == 422

        bad_fuel = client.post(
            "/predict",
            json={
                "brand": "Honda",
                "model": "Civic",
                "year": 2020,
                "mileage_km": 50000,
                "fuel_type": "Nuclear",
                "transmission": "Automatic",
            },
        )
        assert bad_fuel.status_code == 422


def test_predict_valid_and_invalid_model_combinations():
    with TestClient(app) as client:
        valid_combo = client.post(
            "/predict",
            json={
                "brand": "Toyota",
                "model": "Prius",
                "year": 2018,
                "mileage_km": 85000,
                "fuel_type": "Hybrid",
                "transmission": "Automatic",
            },
        )
        assert valid_combo.status_code == 200
        assert valid_combo.json()["predicted_price_pkr"] > 1_000_000

        invalid_combo = client.post(
            "/predict",
            json={
                "brand": "Toyota",
                "model": "Prius",
                "year": 2018,
                "mileage_km": 85000,
                "fuel_type": "Petrol",
                "transmission": "Manual",
            },
        )
        assert invalid_combo.status_code == 422
        assert "not available for Toyota Prius" in invalid_combo.json()["detail"]
