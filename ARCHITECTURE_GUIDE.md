# Complete System & Architecture Guide

This document explains how every piece of the **PakWheels Used-Car Price Estimator** works together—what each website and tool does, how data flows from your browser to the machine learning model and back, and what every folder in the project is responsible for.

---

## 1. The Big Picture: How Everything Connects

```mermaid
flowchart LR
    User["User's Browser (Phone or Laptop)"]
    Vercel["Vercel (Hosts React Frontend)"]
    Render["Render (Hosts FastAPI Backend + ML Model)"]
    GitHub["GitHub (Stores Code & Triggers Deploys)"]

    User -->|"1. Opens website"| Vercel
    Vercel -->|"2. Sends HTML/CSS/JS to browser"| User
    User -->|"3. Sends car details (JSON) via HTTPS"| Render
    Render -->|"4. Runs saved ML pipeline & returns PKR price"| User
    GitHub -->|"Deploys frontend on push"| Vercel
    GitHub -->|"Deploys backend on push"| Render
```

### Step-by-Step: What Happens When a User Estimates a Car Price
1. **You open the website** (`https://pakwheels-price-estimator-mu.vercel.app`) in Chrome or on your phone.
2. **Vercel** sends the React + Tailwind web page to your browser.
3. As soon as the page opens, your browser automatically calls **Render** (`https://pakwheels-price-api.onrender.com/options` and `/insights`) to load:
   - The list of car brands and models (`Toyota` → `Corolla`, `Yaris`, etc.)
   - The feature importance scores and model accuracy table
   *(If Render's free server was sleeping, the frontend shows the "Server is waking up" banner while Render starts up.)*
4. You select a **Brand, Model, Year, Mileage, Fuel Type, and Transmission** and click **Estimate Selling Price**.
5. Your browser sends a `POST /predict` JSON request to **Render**.
6. **FastAPI** on Render validates your input using **Pydantic** (making sure year is `1985–2026`, mileage is `0–500,000`, etc.).
7. FastAPI passes your car details into the saved scikit-learn pipeline (`model_pipeline.joblib`), which fills/scales/encodes the inputs and predicts the price in **PKR**.
8. Render sends back the predicted price, the `± MAE` error range, and a disclaimer. Your browser animates the PKR number on screen.

---

## 2. Websites & Cloud Services Used (And Their Roles)

| Website / Service | What It Does | Why We Need It |
| --- | --- | --- |
| **GitHub** (`github.com`) | Hosts our source code repository (`oyeefariiii/pakwheels-price-estimator`) with version history (commits). | Acts as the single source of truth. Both Vercel and Render pull the code directly from GitHub. |
| **Render** (`render.com`) | Runs our **Python + FastAPI** backend server and keeps `model_pipeline.joblib` loaded in memory. | Vercel is built for frontends; Render gives us a real Python server that can run `scikit-learn`, `pandas`, and `uvicorn`. |
| **Vercel** (`vercel.com`) | Builds our **React + Vite** frontend (`npm run build`) and serves the static HTML/CSS/JS globally over HTTPS. | Gives us fast, free hosting for the user interface and connects to Render using the `VITE_API_URL` environment variable. |
| **PakWheels Dataset on GitHub** (`usamabhatti1998/pakistan_used_cars`) | Provided the real `pakwheels_used_cars_2026_clean.csv` dataset (`10,589` listings scraped `2026-09-28`). | Gives the model real 2026 Pakistani car prices in PKR instead of synthetic or outdated numbers. |

---

## 3. Software & Frameworks Used

### Backend & Machine Learning (Python)
- **Python (`3.13` / `3.15`):** The programming language used for data cleaning, model training, and the API server.
- **pandas & numpy:** Used in `train.py` to load the CSV, clean invalid rows, and prepare data tables.
- **scikit-learn:** The machine learning library that powers our `Pipeline`, `ColumnTransformer`, `SimpleImputer`, `StandardScaler`, `OneHotEncoder`, `TransformedTargetRegressor`, `RandomizedSearchCV`, `GradientBoostingRegressor`, and `permutation_importance`.
- **joblib:** Saves the entire trained scikit-learn pipeline into one compact `0.48 MB` file (`model_pipeline.joblib`) and loads it at API startup.
- **FastAPI:** The Python web framework that creates `/health`, `/options`, `/predict`, and `/insights`, handles CORS, and validates requests with **Pydantic**.
- **uvicorn:** The ASGI web server that actually runs the FastAPI application and listens for HTTP requests.
- **pytest & httpx:** Used to write and run automated API tests (`backend/tests/test_api.py`).

### Frontend (JavaScript / React)
- **Node.js & npm:** Installed on your computer so we can install frontend packages and run Vite build/dev tools.
- **React:** Builds the interactive UI (brand-dependent model dropdowns, synchronized mileage slider/input, button selectors, animated price display).
- **Vite:** The fast build tool and local dev server that bundles React and injects `VITE_API_URL` during build.
- **Tailwind CSS (v4):** Styles the entire UI (responsive layout, spacing, emerald accent color, and light/dark mode) using utility classes.

---

## 4. How the Framework Works Together (Training vs. Serving)

It helps to think of the project in **two separate phases**:

1. **Offline Training Phase (run once by you via `python train.py`):**
   - Reads `backend/data/pakwheels_2026.csv`.
   - Cleans duplicates and impossible values (`10,589` → `10,415` rows).
   - Splits 80% train / 20% test (`random_state=42`).
   - Tunes models with 5-fold `RandomizedSearchCV` on the training split, picks **Gradient Boosting**, evaluates once on the test set (`R² = 0.9216`, `MAE = 524,818 PKR`), and computes permutation feature importance.
   - Exports `model_pipeline.joblib` + `model_metadata.json` into `backend/artifacts/`.

2. **Live Serving Phase (runs 24/7 on Render + Vercel):**
   - Render does **not** re-train the model on every request. At startup (`lifespan`), `app.py` loads `model_pipeline.joblib` and `model_metadata.json` once into memory.
   - When Vercel's frontend calls `/predict`, FastAPI runs a fast single-row `pipeline.predict(...)` call and returns the result in milliseconds.

---

## 5. What Every Folder & Key File Does

```text
D:\Project 1\
├── backend/                          # Everything related to ML & the Python API
│   ├── data/
│   │   └── pakwheels_2026.csv        # Raw PakWheels 2026 listings (10,589 rows)
│   ├── artifacts/
│   │   ├── model_pipeline.joblib     # Saved end-to-end scikit-learn Pipeline (0.48 MB)
│   │   └── model_metadata.json       # CV results, test metrics, feature importance, dropdown options
│   ├── tests/
│   │   └── test_api.py               # 6 automated pytest tests for all API endpoints
│   ├── train.py                      # Script to clean data, train/tune models, evaluate, and save artifacts
│   ├── app.py                        # FastAPI server (/health, /options, /predict, /insights)
│   ├── requirements.txt              # Pinned Python packages for Render & local setup
│   └── .python-version               # Tells Render to use Python 3.13
│
├── frontend/                         # Everything related to the React web interface
│   ├── src/
│   │   ├── components/
│   │   │   ├── PriceResult.jsx       # Animated PKR price card, ±MAE range, quick-fill presets, error/loading states
│   │   │   ├── FeatureImportanceChart.jsx # Horizontal bar chart ("What affects price")
│   │   │   └── ModelSummary.jsx      # Plain-language model reliability card & 4-model CV table
│   │   ├── App.jsx                   # Main layout, dark/light toggle, form state, wake-up banner
│   │   ├── api.js                    # Fetch wrapper with 2.5s cold-start detector & PKR formatters
│   │   ├── index.css                 # Tailwind v4 setup + dark mode variant + reveal animation
│   │   └── main.jsx                  # React entry point
│   ├── index.html                    # HTML shell + Google Font (Plus Jakarta Sans)
│   ├── package.json                  # Frontend dependencies and npm scripts (dev, build)
│   ├── vite.config.js                # Vite + React + Tailwind plugin config
│   └── .env.example                  # Example env file showing VITE_API_URL
│
├── render.yaml                       # Render deployment blueprint for the backend
├── .gitignore                        # Keeps node_modules, dist, .venv, and caches out of GitHub
├── README.md                         # Project overview and local run instructions
├── SUBMISSION.md                     # University portal submission summary & checklist
├── VIVA_NOTES.md                     # Simple explanations + 20 viva Q&As
└── ARCHITECTURE_GUIDE.md             # This guide explaining how everything connects
```

---

## 6. How Environment Variables Connect Vercel and Render

- Locally, `frontend/src/api.js` falls back to `http://localhost:8000` so you can test on your own computer.
- In production on **Vercel**, we set `VITE_API_URL=https://pakwheels-price-api.onrender.com`.
- Because Vite builds static files, it bakes `VITE_API_URL` into the frontend bundle at build time, so the live site at `https://pakwheels-price-estimator-mu.vercel.app` knows to send API requests to Render instead of `localhost`.
- On **Render**, `app.py` enables CORS for `https://*.vercel.app` (and `CORS_ORIGINS`), allowing your browser to safely receive responses from Render while on the Vercel domain.
