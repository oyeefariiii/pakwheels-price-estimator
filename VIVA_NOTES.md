# Viva Preparation Notes

## 1. How Each Part Works (In Simple Language)

### Data & Cleaning (`backend/train.py`)
- We started with `10,589` real PakWheels listings (scraped `2026-09-28`) priced in PKR.
- We removed `174` bad rows: `19` exact duplicates, `36` years outside `1985–2026`, `48` extreme prices outside `200k–50M PKR`, and `71` impossible mileages (`>500,000 km` or `<100 km` on pre-2025 cars). That left `10,415` clean rows.
- We kept `93` missing mileages and `10` missing fuel types so the scikit-learn pipeline's `SimpleImputer` learns how to fill missing values from the training data only.
- **Condition substitute:** PakWheels listings have no `condition` column, so we used `transmission` (`Automatic` / `Manual`), which is real data in every listing.

### Machine Learning Pipeline (`backend/train.py`)
- **80/20 Split First:** We split into `8,332` training rows and `2,083` test rows (`random_state=42`) before fitting anything, preventing data leakage.
- **Preprocessing (`ColumnTransformer`):**
  - Numbers (`year`, `mileage_km`): fill missing with median, then standardize with `StandardScaler`.
  - `model`: fill missing with most frequent, group rare models with `OneHotEncoder(min_frequency=...)`, and map unseen models safely using `handle_unknown="infrequent_if_exist"`.
  - `brand`, `fuel_type`, `transmission`: fill missing with most frequent, then one-hot encode with `handle_unknown="ignore"`.
- **Log-Transform (`TransformedTargetRegressor`):** Car prices are right-skewed (many 20–50 Lakh cars, fewer 2–4 Crore SUVs). Predicting `log1p(price)` and converting back with `expm1` stabilizes errors across cheap and expensive cars.
- **5-Fold Cross-Validation (`RandomizedSearchCV`):**
  - Dummy Baseline: CV MAE `2,652,590 PKR`, CV R² `-0.0654`
  - Ridge Regression: CV MAE `605,184 PKR`, CV R² `0.8907`
  - Random Forest: CV MAE `632,029 PKR`, CV R² `0.8576`
  - **Gradient Boosting (Winner):** CV MAE `580,577 PKR`, CV R² `0.8752`
- **Held-Out Test Set (Used Once):**
  - **MAE:** `524,818 PKR` (average absolute error is ~5.25 Lakh PKR)
  - **RMSE:** `1,361,312 PKR` (penalizes larger errors on luxury cars)
  - **R²:** `0.9216` (the model explains 92.2% of price variation)
- **Permutation Importance (Test Set):**
  - Car Model: `37.8%` (`ΔR² = 0.6981`)
  - Model Year: `24.4%` (`ΔR² = 0.4514`)
  - Brand: `18.4%` (`ΔR² = 0.3397`)
  - Transmission: `12.3%` (`ΔR² = 0.2267`)
  - Fuel Type: `5.2%` (`ΔR² = 0.0957`)
  - Mileage (km): `1.9%` (`ΔR² = 0.0357`)

### Backend (`backend/app.py`)
- FastAPI loads the `0.48 MB` `model_pipeline.joblib` once at startup using `lifespan`.
- `/health` checks readiness, `/options` feeds brand-dependent models and valid choices, `/predict` validates inputs with Pydantic and returns the predicted PKR price + `± MAE` range, and `/insights` returns model metrics and feature importances.

### Frontend (`frontend/src/App.jsx`)
- React + Vite + Tailwind CSS app that fetches `/options` and `/insights`, updates models dynamically when brand changes, syncs a mileage slider with a numeric input, animates the predicted PKR price, renders a feature importance bar chart, and shows a cold-start banner if free hosting takes >2.5s to wake up.

---

## 2. 20 Likely Viva Questions & Answers

1. **Why is this a regression problem and not classification?**
   Because the target (`price_pkr`) is a continuous numeric value in PKR rather than discrete categories.
2. **Why did you split 80/20 before preprocessing?**
   To prevent data leakage. If we computed medians, scalers, or frequent categories on the whole dataset, information from the test set would leak into training.
3. **Why put preprocessing and the model in one `Pipeline`?**
   So the exact same transformations learned on training data are automatically applied during cross-validation, testing, and live API predictions without train-serving skew.
4. **What does `ColumnTransformer` do?**
   It applies different preprocessing steps to different column types in parallel—scaling numeric columns while one-hot encoding categorical columns.
5. **Why use `TransformedTargetRegressor` with `log1p` and `expm1`?**
   Car prices span from ~2 Lakh to 5 Crore PKR and are right-skewed. Training on log-prices reduces the influence of extreme high-priced cars and improves percentage-level accuracy.
6. **How do you handle rare car models and unseen categories at prediction time?**
   `OneHotEncoder` uses `min_frequency` to group rare models into an infrequent bucket and `handle_unknown="infrequent_if_exist"` (or `"ignore"`) so unseen categories never crash the API.
7. **Why did you compare against a `DummyRegressor` baseline?**
   To prove the ML model actually learns meaningful patterns. Dummy median prediction had CV R² `-0.0654` (MAE ~26.5 Lakh), whereas Gradient Boosting reached CV R² `0.8752` (MAE ~5.81 Lakh).
8. **Why use `RandomizedSearchCV` instead of testing hyperparameters on the test set?**
   Tuning on the test set would overfit to it. `RandomizedSearchCV` uses 5-fold cross-validation on the training split only, keeping the test set untouched for a single final evaluation.
9. **Why did Gradient Boosting beat Ridge and Random Forest here?**
   Gradient Boosting builds trees sequentially to correct previous errors and captures non-linear interactions (e.g., how depreciation by year differs between Corolla and Civic) better than linear Ridge, without overfitting like deep Random Forest trees.
10. **Why is RMSE (`1,361,312 PKR`) higher than MAE (`524,818 PKR`)?**
    RMSE squares errors before averaging, so a few larger errors on expensive luxury SUVs pull RMSE up more than MAE.
11. **What does R² = `0.9216` mean in plain words?**
    Our model explains about 92.2% of the variation in used-car prices across unseen PakWheels listings.
12. **How does permutation importance work?**
    It shuffles one feature column at a time in the test set and measures how much R² drops. A bigger drop means the model relies heavily on that feature (`Car Model` and `Model Year` are top drivers).
13. **Why was `Mileage (km)` only `1.9%` in permutation importance?**
    Because `Model Year` already captures much of a car's wear/age, and in Pakistan buyers value model, year, and transmission heavily; mileage still refines the estimate within the same model-year.
14. **Why did you use `transmission` instead of `condition`?**
    The PakWheels 2026 dataset has no condition column. Rather than fabricating fake condition values, we used `transmission` (`Automatic` / `Manual`), an authentic feature in the data.
15. **Why show a price range (`± MAE`) instead of only one exact number?**
    No model sees physical paint, engine health, or accident history. Showing `predicted ± 524,818 PKR` gives buyers and sellers an honest, realistic market band.
16. **Why load the `.joblib` model once at FastAPI startup (`lifespan`)?**
    Loading from disk on every HTTP request would add latency and memory churn. Loading once at startup keeps `/predict` responses fast (a few milliseconds).
17. **How does Pydantic help the backend?**
    It automatically validates types and ranges (e.g., rejecting year `1950` or negative mileage with a clear HTTP `422` error) before the model ever runs.
18. **Why configure CORS on the backend?**
    Because the React frontend on Vercel runs on a different origin (domain/port) than the FastAPI backend on Render, so browsers require explicit `Access-Control-Allow-Origin` headers.
19. **How does the frontend connect to the backend without hardcoding URLs?**
    Using Vite's `import.meta.env.VITE_API_URL` environment variable (defaulting to `http://localhost:8000` locally and set to the Render URL in Vercel).
20. **What are the main limitations and future improvements?**
    The model doesn't see inspection reports, paint/body condition, or city/registration differences. Adding PakWheels inspection scores, engine CC, and city—plus periodic retraining—would further reduce MAE.
