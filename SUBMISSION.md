# University Project Submission

## Project Title
**Intelligent Used-Car Price Estimator (Regression)**

## Problem Statement
Buying or selling a used car in Pakistan often relies on guesswork because prices vary widely across brands, models, manufacturing years, fuel types, mileage, and transmissions. This project builds an end-to-end machine learning web application that predicts a used car's fair market selling price in Pakistani Rupees (PKR), reports a realistic error range, and shows which features influence the price most.

## Dataset
- **Source:** Public PakWheels 2026 used-car listings (`pakwheels_used_cars_2026_clean.csv`, scraped `2026-09-28`, `10,589` rows).
- **Cleaning:** Removed `174` invalid/duplicate rows (`19` exact duplicates, `36` invalid years outside `1985–2026`, `48` extreme prices outside `200,000–50,000,000 PKR`, and `71` impossible mileages), leaving `10,415` clean listings.
- **Honest Condition Substitute:** Because PakWheels listings do not include a condition grade column, **`transmission`** (`Automatic` / `Manual`)—an authentic attribute present in every listing—is used instead of synthesizing fake condition values.

## What Was Built
1. **End-to-End ML Pipeline (`backend/train.py`):**
   - 80/20 train/test split (`random_state=42`) before any fitting.
   - `ColumnTransformer` (median/most-frequent imputation, numeric scaling, rare-model grouping with `OneHotEncoder(min_frequency=...)`, safe handling of unknown categories) wrapped in `TransformedTargetRegressor` (log/expm1 target transform).
   - 5-fold `RandomizedSearchCV` comparing `DummyRegressor`, `Ridge`, `RandomForestRegressor`, and `GradientBoostingRegressor`.
   - **Gradient Boosting** achieved the best CV MAE (`580,577 PKR`) and scored **MAE = `524,818 PKR`**, **RMSE = `1,361,312 PKR`**, and **R² = `0.9216`** on the held-out test set.
   - Permutation importance showed **Car Model (`37.8%`)**, **Model Year (`24.4%`)**, **Brand (`18.4%`)**, **Transmission (`12.3%`)**, **Fuel Type (`5.2%`)**, and **Mileage (`1.9%`)** drive the price.
2. **FastAPI Backend (`backend/app.py`):**
   - Exposes `/health`, `/options`, `/predict`, and `/insights` with Pydantic input validation, CORS, startup `joblib` loading (`0.48 MB`), and `pytest` endpoint tests (`6/6` passing).
3. **React + Vite + Tailwind Frontend (`frontend/`):**
   - Responsive, keyboard-accessible UI with light/dark mode, brand-dependent model dropdown, synchronized mileage slider + number box, button-style fuel/transmission selectors, animated PKR estimate with ±MAE range, permutation importance chart, plain-language model reliability summary, and a cold-start wake-up notice.

## Mandatory Requirements Checklist
- [x] One end-to-end scikit-learn `Pipeline` combining preprocessing and model (`backend/train.py` → `build_pipeline`)
- [x] Cross-validated hyperparameter search (`backend/train.py` → 5-fold `RandomizedSearchCV`)
- [x] Final evaluation on a held-out 20% test set (`backend/train.py` → `test_metrics`: MAE `524,818 PKR`, RMSE `1,361,312 PKR`, R² `0.9216`)
- [x] Public GitHub repository (`https://github.com/oyeefariiii/pakwheels-price-estimator`)
- [x] Live deployed web app (Frontend: `https://pakwheels-price-estimator-mu.vercel.app` | Backend API: `https://pakwheels-price-api.onrender.com`)
