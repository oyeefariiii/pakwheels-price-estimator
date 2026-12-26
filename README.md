# PakWheels Used-Car Price Estimator

An end-to-end machine learning web application that predicts used-car selling prices in **PKR** from real Pakistani market listings, shows typical error bounds, and explains which features drive each car's price.

- **GitHub Repository:** https://github.com/oyeefariiii/pakwheels-price-estimator
- **Live Web App:** https://pakwheels-price-estimator-mu.vercel.app
- **Live API:** https://pakwheels-price-api.onrender.com

---

## Dataset & Cleaning

- **Source:** [usamabhatti1998/pakistan_used_cars](https://github.com/usamabhatti1998/pakistan_used_cars) (`pakwheels_used_cars_2026_clean.csv`)
- **Scraped Date:** `2026-09-28`
- **Currency:** Pakistani Rupees (`PKR`)
- **Note on `condition`:** Public PakWheels listings do not contain a vehicle condition grade column. Instead of generating synthetic condition values, this project uses **`transmission`** (`Automatic` / `Manual`)—an authentic attribute present in every listing—as an honest substitute.

### Cleaning Summary (`10,589` raw → `10,415` clean rows)
| Step | Rows Removed | Reason |
| --- | ---: | --- |
| Exact duplicates | 19 | Repeated `(brand, model, year, mileage_km, fuel_type, transmission, price_pkr)` rows |
| Invalid years | 36 | Years outside `1985–2026` (vintage/entry errors) |
| Extreme prices | 48 | Prices outside `200,000–50,000,000 PKR` |
| Impossible mileages | 71 | Mileage `> 500,000 km` or `< 100 km` on pre-2025 cars |
| **Total removed** | **174** | **10,415 clean rows retained** |

`93` missing `mileage_km` values and `10` missing `fuel_type` values are intentionally kept and imputed inside the scikit-learn `Pipeline`.

### Valid Fuel & Transmission Combinations
To prevent unrealistic selections (such as picking `Hybrid` for a model that has no hybrid variant), `/options` returns valid `(fuel_type, transmission)` pairs per brand and model extracted directly from the cleaned dataset. A combination is treated as valid only if it appears at least **3 times** (filtering out 71 one-off mis-tagged listings). If a rare model has fewer than 3 listings for any pair, its observed combinations are kept so every model stays selectable. Both the React UI and `/predict` enforce these pairings.

---

## Machine Learning Pipeline

All preprocessing and modeling live inside one scikit-learn `Pipeline` (`backend/train.py`):
- **80/20 split** (`8,332` train / `2,083` test, `random_state=42`) performed before fitting or tuning anything.
- **`ColumnTransformer`**:
  - Numeric (`year`, `mileage_km`): `SimpleImputer(strategy="median")` + `StandardScaler()`
  - Rare-model grouping (`model`): `SimpleImputer(strategy="most_frequent")` + `OneHotEncoder(min_frequency=..., handle_unknown="infrequent_if_exist")`
  - Other categories (`brand`, `fuel_type`, `transmission`): `SimpleImputer(strategy="most_frequent")` + `OneHotEncoder(handle_unknown="ignore")`
- **Log-target regression:** `TransformedTargetRegressor(func=np.log1p, inverse_func=np.expm1)`
- **5-fold `RandomizedSearchCV` model selection (chosen strictly by CV MAE):**

| Model | CV MAE (PKR) | CV RMSE (PKR) | CV R² |
| --- | ---: | ---: | ---: |
| Dummy Baseline (median) | 2,652,590 | 5,120,276 | -0.0654 |
| Ridge Regression | 605,184 | 1,634,005 | 0.8907 |
| Random Forest | 632,029 | 1,870,491 | 0.8576 |
| **Gradient Boosting (Selected)** | **580,577** | **1,752,076** | **0.8752** |

- **Held-out Test Set (evaluated once):**
  - **MAE:** `524,818 PKR`
  - **RMSE:** `1,361,312 PKR`
  - **R²:** `0.9216`
- **Saved Artifact:** `backend/artifacts/model_pipeline.joblib` (`0.48 MB`)

---

## Project Structure

```text
├── backend/
│   ├── app.py                  # FastAPI server (/health, /options, /predict, /insights)
│   ├── train.py                # End-to-end training, 5-fold CV tuning, test evaluation
│   ├── requirements.txt        # Pinned Python dependencies
│   ├── data/pakwheels_2026.csv # Raw PakWheels 2026 dataset
│   ├── artifacts/              # Saved joblib pipeline + model_metadata.json
│   └── tests/test_api.py       # Pytest API tests
├── frontend/
│   ├── src/App.jsx             # Estimator form, theme toggle, cold-start banner
│   ├── src/api.js              # API client and PKR formatters
│   └── src/components/         # PriceResult, FeatureImportanceChart, ModelSummary
├── render.yaml                 # Render backend deployment blueprint
└── README.md                   # Project overview and local setup instructions
```

---

## Local Setup & Run

### 1. Backend
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt

# (Optional) Re-train the model from scratch:
python train.py

# Run tests:
pytest -v

# Start the API server:
uvicorn app:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173` in your browser.
