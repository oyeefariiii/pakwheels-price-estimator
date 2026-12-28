"""Train, tune, evaluate, and export the PakWheels used-car price estimator pipeline."""

from __future__ import annotations

import json
import logging
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import KFold, RandomizedSearchCV, cross_validate, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger(__name__)

RANDOM_STATE = 42
BASE_DIR = Path(__file__).resolve().parent
DATA_PATH = BASE_DIR / "data" / "pakwheels_2026.csv"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "model_pipeline.joblib"
METADATA_PATH = ARTIFACTS_DIR / "model_metadata.json"

FEATURE_COLS = ["brand", "model", "year", "mileage_km", "fuel_type", "transmission"]
TARGET_COL = "price_pkr"

DATASET_INFO = {
    "name": "PakWheels Used Cars Dataset (2026)",
    "source_url": "https://github.com/usamabhatti1998/pakistan_used_cars",
    "scraped_date": "2026-09-28",
    "currency": "PKR",
    "condition_substitute": {
        "requested_field": "condition",
        "used_field": "transmission",
        "reason": (
            "The PakWheels 2026 dataset does not contain a vehicle condition grade. "
            "Instead of synthesizing fake condition values, we use transmission "
            "(Automatic / Manual), an authentic attribute present in every listing."
        ),
    },
}


def load_and_clean_data(csv_path: Path) -> tuple[pd.DataFrame, dict]:
    """Load raw PakWheels CSV and remove duplicates, bad types, and impossible values."""
    if not csv_path.exists():
        raise FileNotFoundError(f"Dataset not found at {csv_path}")

    raw_df = pd.read_csv(csv_path)
    missing_cols = set(FEATURE_COLS + [TARGET_COL]) - set(raw_df.columns)
    if missing_cols:
        raise ValueError(f"Missing required columns in CSV: {sorted(missing_cols)}")

    raw_rows = int(len(raw_df))
    df = raw_df[FEATURE_COLS + [TARGET_COL]].copy()

    # Standardize string columns and coerce numeric columns safely.
    for col in ["brand", "model", "fuel_type", "transmission"]:
        df[col] = df[col].astype("string").str.strip().replace("", pd.NA)
    for col in ["year", "mileage_km", TARGET_COL]:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Keep rows with missing mileage_km or fuel_type so the pipeline imputer handles them.
    before_req = len(df)
    df = df.dropna(subset=["brand", "model", "year", "transmission", TARGET_COL])
    dropped_missing_required = before_req - len(df)

    before_dup = len(df)
    df = df.drop_duplicates()
    dropped_duplicates = before_dup - len(df)

    before_year = len(df)
    df = df[(df["year"] >= 1985) & (df["year"] <= 2026)]
    dropped_bad_years = before_year - len(df)

    before_price = len(df)
    df = df[(df[TARGET_COL] >= 200_000) & (df[TARGET_COL] <= 50_000_000)]
    dropped_extreme_prices = before_price - len(df)

    before_mileage = len(df)
    impossible_mileage = (
        (df["mileage_km"] < 0)
        | (df["mileage_km"] > 500_000)
        | ((df["year"] < 2025) & (df["mileage_km"] < 100))
    )
    df = df[~impossible_mileage.fillna(False)]
    dropped_impossible_mileage = before_mileage - len(df)

    if df.empty:
        raise ValueError("No rows remained after data cleaning.")

    # Convert pandas nullable string dtype to standard object/float for scikit-learn compatibility.
    for col in ["brand", "model", "fuel_type", "transmission"]:
        df[col] = df[col].astype(object).where(df[col].notna(), np.nan)
    df["year"] = df["year"].astype(int)
    df["mileage_km"] = df["mileage_km"].astype(float)
    df[TARGET_COL] = df[TARGET_COL].astype(float)

    cleaning_summary = {
        "raw_rows": raw_rows,
        "clean_rows": int(len(df)),
        "total_removed": int(raw_rows - len(df)),
        "removed_breakdown": {
            "missing_required_fields": int(dropped_missing_required),
            "exact_duplicates": int(dropped_duplicates),
            "impossible_years_outside_1985_2026": int(dropped_bad_years),
            "extreme_prices_outside_200k_50m_pkr": int(dropped_extreme_prices),
            "impossible_mileage_lt_0_gt_500k_or_lt_100_pre2025": int(dropped_impossible_mileage),
        },
        "retained_missing_imputed_in_pipeline": {
            "mileage_km": int(df["mileage_km"].isna().sum()),
            "fuel_type": int(df["fuel_type"].isna().sum()),
        },
    }
    return df.reset_index(drop=True), cleaning_summary


def build_pipeline(regressor) -> Pipeline:
    """Create one end-to-end preprocessing + log-target regression pipeline."""
    numeric_pipe = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    model_pipe = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        (
            "ohe",
            OneHotEncoder(
                min_frequency=10,
                handle_unknown="infrequent_if_exist",
                sparse_output=False,
            ),
        ),
    ])
    categorical_pipe = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
    ])

    preprocessor = ColumnTransformer(
        transformers=[
            ("num", numeric_pipe, ["year", "mileage_km"]),
            ("rare_model", model_pipe, ["model"]),
            ("cat", categorical_pipe, ["brand", "fuel_type", "transmission"]),
        ]
    )

    target_regressor = TransformedTargetRegressor(
        regressor=regressor,
        func=np.log1p,
        inverse_func=np.expm1,
    )
    return Pipeline([
        ("preprocessor", preprocessor),
        ("regressor", target_regressor),
    ])


def evaluate_regression(y_true: pd.Series, y_pred: np.ndarray) -> dict[str, float]:
    """Compute MAE, RMSE, and R2 in original PKR units."""
    return {
        "mae_pkr": round(float(mean_absolute_error(y_true, y_pred)), 2),
        "rmse_pkr": round(float(root_mean_squared_error(y_true, y_pred)), 2),
        "r2": round(float(r2_score(y_true, y_pred)), 4),
    }


def extract_valid_combinations(
    df: pd.DataFrame,
    valid_brands: list[str],
    models_by_brand: dict[str, list[str]],
    fuel_order: list[str],
    transmission_order: list[str],
    min_count: int = 3,
) -> dict[str, dict[str, list[dict[str, str]]]]:
    """Build valid (fuel_type, transmission) pairs per brand and model from cleaned data."""
    fuel_rank = {item: idx for idx, item in enumerate(fuel_order)}
    trans_rank = {item: idx for idx, item in enumerate(transmission_order)}
    combinations: dict[str, dict[str, list[dict[str, str]]]] = {}

    for brand in valid_brands:
        brand_combos: dict[str, list[dict[str, str]]] = {}
        brand_df = df[df["brand"] == brand]
        for model_name in models_by_brand.get(brand, []):
            model_df = brand_df[brand_df["model"] == model_name]
            subset = model_df.dropna(subset=["fuel_type", "transmission"])
            counts = subset.groupby(["fuel_type", "transmission"]).size()
            kept = counts[counts >= min_count]
            if kept.empty:
                kept = counts

            pairs = [
                {"fuel_type": str(fuel), "transmission": str(trans)}
                for fuel, trans in kept.index
            ]
            if not pairs:
                trans_mode = model_df["transmission"].dropna().mode()
                fallback_trans = (
                    str(trans_mode.iloc[0]) if not trans_mode.empty else transmission_order[0]
                )
                pairs = [{"fuel_type": fuel_order[0], "transmission": fallback_trans}]

            pairs.sort(
                key=lambda p: (
                    fuel_rank.get(p["fuel_type"], 999),
                    trans_rank.get(p["transmission"], 999),
                )
            )
            brand_combos[model_name] = pairs
        combinations[brand] = brand_combos
    return combinations


def extract_options(df: pd.DataFrame) -> dict:
    """Build clean dropdown options (brands, models per brand, fuels, transmissions)."""
    brand_counts = df["brand"].value_counts()
    valid_brands = sorted(brand_counts[brand_counts >= 3].index.tolist())

    models_by_brand: dict[str, list[str]] = {}
    for brand in valid_brands:
        brand_models = sorted(df.loc[df["brand"] == brand, "model"].dropna().unique().tolist())
        if brand_models:
            models_by_brand[brand] = brand_models

    fuel_types = df["fuel_type"].dropna().value_counts().index.tolist()
    transmissions = df["transmission"].dropna().value_counts().index.tolist()
    valid_combinations = extract_valid_combinations(
        df, valid_brands, models_by_brand, fuel_types, transmissions
    )

    return {
        "brands": valid_brands,
        "models_by_brand": models_by_brand,
        "fuel_types": fuel_types,
        "transmissions": transmissions,
        "valid_combinations": valid_combinations,
        "year_min": int(df["year"].min()),
        "year_max": int(df["year"].max()),
        "mileage_min": 0,
        "mileage_max": int(df["mileage_km"].max()),
    }


def main() -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    df, cleaning_summary = load_and_clean_data(DATA_PATH)
    logger.info(
        "Cleaned dataset: %d / %d rows kept.",
        cleaning_summary["clean_rows"],
        cleaning_summary["raw_rows"],
    )

    X = df[FEATURE_COLS]
    y = df[TARGET_COL]

    # Split 80/20 before fitting or tuning anything to prevent data leakage.
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=RANDOM_STATE
    )

    cv = KFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    scoring = {
        "mae": "neg_mean_absolute_error",
        "rmse": "neg_root_mean_squared_error",
        "r2": "r2",
    }

    # 1. Baseline: DummyRegressor (5-fold CV)
    dummy_pipe = build_pipeline(DummyRegressor(strategy="median"))
    dummy_cv = cross_validate(dummy_pipe, X_train, y_train, cv=cv, scoring=scoring, n_jobs=-1)
    model_comparisons = [
        {
            "name": "Dummy Baseline",
            "cv_mae_pkr": round(float(-dummy_cv["test_mae"].mean()), 2),
            "cv_rmse_pkr": round(float(-dummy_cv["test_rmse"].mean()), 2),
            "cv_r2": round(float(dummy_cv["test_r2"].mean()), 4),
            "best_params": {"strategy": "median"},
        }
    ]

    # 2. Tuned candidate models via 5-fold RandomizedSearchCV
    # Note: n_jobs=1 inside RandomForest avoids nested parallelism overhead with RandomizedSearchCV.
    search_specs = [
        (
            "Ridge Regression",
            Ridge(),
            {
                "regressor__regressor__alpha": [0.05, 0.1, 0.5, 1.0, 3.0, 10.0, 30.0],
                "preprocessor__rare_model__ohe__min_frequency": [5, 10, 15],
            },
            10,
        ),
        (
            "Random Forest",
            RandomForestRegressor(random_state=RANDOM_STATE, n_jobs=1),
            {
                "regressor__regressor__n_estimators": [120, 180, 240],
                "regressor__regressor__max_depth": [14, 18, 22],
                "regressor__regressor__min_samples_leaf": [2, 3, 5],
                "regressor__regressor__max_features": [0.5, 0.7, 1.0],
                "preprocessor__rare_model__ohe__min_frequency": [5, 10, 15],
            },
            12,
        ),
        (
            "Gradient Boosting",
            GradientBoostingRegressor(random_state=RANDOM_STATE),
            {
                "regressor__regressor__n_estimators": [200, 300, 400],
                "regressor__regressor__learning_rate": [0.05, 0.08, 0.12],
                "regressor__regressor__max_depth": [4, 5, 6],
                "regressor__regressor__min_samples_leaf": [3, 5, 10],
                "regressor__regressor__subsample": [0.8, 1.0],
                "preprocessor__rare_model__ohe__min_frequency": [5, 10, 15],
            },
            12,
        ),
    ]

    best_cv_mae = float("inf")
    best_model_name = ""
    best_estimator: Pipeline | None = None

    for name, estimator, param_dist, n_iter in search_specs:
        logger.info("Tuning %s with 5-fold RandomizedSearchCV (%d iterations)...", name, n_iter)
        search = RandomizedSearchCV(
            estimator=build_pipeline(estimator),
            param_distributions=param_dist,
            n_iter=n_iter,
            cv=cv,
            scoring=scoring,
            refit="mae",
            random_state=RANDOM_STATE,
            n_jobs=-1,
        )
        search.fit(X_train, y_train)
        idx = search.best_index_
        cv_mae = float(-search.cv_results_["mean_test_mae"][idx])
        cv_rmse = float(-search.cv_results_["mean_test_rmse"][idx])
        cv_r2 = float(search.cv_results_["mean_test_r2"][idx])

        clean_params = {
            k.split("__")[-1]: (v.item() if hasattr(v, "item") else v)
            for k, v in search.best_params_.items()
        }
        model_comparisons.append(
            {
                "name": name,
                "cv_mae_pkr": round(cv_mae, 2),
                "cv_rmse_pkr": round(cv_rmse, 2),
                "cv_r2": round(cv_r2, 4),
                "best_params": clean_params,
            }
        )
        logger.info(
            "  %s -> CV MAE: %,.0f PKR | CV RMSE: %,.0f PKR | CV R2: %.4f",
            name,
            cv_mae,
            cv_rmse,
            cv_r2,
        )

        if cv_mae < best_cv_mae:
            best_cv_mae = cv_mae
            best_model_name = name
            best_estimator = search.best_estimator_

    if best_estimator is None:
        raise RuntimeError("No model was successfully selected during training.")
    logger.info("Selected model by CV MAE: %s", best_model_name)

    # Evaluate the chosen pipeline once on the held-out test set.
    y_test_pred = best_estimator.predict(X_test)
    test_metrics = evaluate_regression(y_test, y_test_pred)
    logger.info("Held-out test metrics: %s", test_metrics)

    # Permutation importance on the held-out test set (in original input feature space).
    perm = permutation_importance(
        best_estimator,
        X_test,
        y_test,
        scoring="r2",
        n_repeats=10,
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )
    raw_importances = np.maximum(perm.importances_mean, 0.0)
    total_importance = float(raw_importances.sum()) or 1.0

    label_map = {
        "brand": "Brand",
        "model": "Car Model",
        "year": "Model Year",
        "mileage_km": "Mileage (km)",
        "fuel_type": "Fuel Type",
        "transmission": "Transmission",
    }
    feature_importance = [
        {
            "feature": col,
            "label": label_map[col],
            "importance_r2_drop": round(float(perm.importances_mean[i]), 4),
            "importance_std": round(float(perm.importances_std[i]), 4),
            "relative_pct": round(float(raw_importances[i] / total_importance * 100), 1),
        }
        for i, col in enumerate(FEATURE_COLS)
    ]
    feature_importance.sort(key=lambda item: item["importance_r2_drop"], reverse=True)

    # Save compressed pipeline artifact and check size.
    joblib.dump(best_estimator, MODEL_PATH, compress=3)
    size_mb = MODEL_PATH.stat().st_size / (1024 * 1024)
    logger.info("Saved pipeline to %s (%.2f MB)", MODEL_PATH, size_mb)

    metadata = {
        "dataset": DATASET_INFO,
        "cleaning": cleaning_summary,
        "split": {
            "train_rows": int(len(X_train)),
            "test_rows": int(len(X_test)),
            "test_size": 0.2,
            "random_state": RANDOM_STATE,
        },
        "selected_model": best_model_name,
        "model_comparisons": model_comparisons,
        "test_metrics": test_metrics,
        "feature_importance": feature_importance,
        "options": extract_options(df),
        "artifact_size_mb": round(size_mb, 2),
        "versions": {
            "scikit_learn": sklearn.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "joblib": joblib.__version__,
        },
    }
    METADATA_PATH.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    logger.info("Saved metadata to %s", METADATA_PATH)


if __name__ == "__main__":
    main()
