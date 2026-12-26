import { useEffect, useState } from "react";
import { fetchInsights, fetchOptions, predictPrice } from "./api";
import FeatureImportanceChart from "./components/FeatureImportanceChart";
import ModelSummary from "./components/ModelSummary";
import PriceResult from "./components/PriceResult";

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />
    </svg>
  );
}

function syncSelectionsForModel(optsData, nextBrand, nextModel, currentFuel, currentTransmission) {
  const combos = optsData?.valid_combinations?.[nextBrand]?.[nextModel] || [];
  if (!nextModel || combos.length === 0) {
    return { fuelType: "", transmission: "" };
  }

  const validFuels = [...new Set(combos.map((c) => c.fuel_type))];
  const nextFuel =
    validFuels.length === 1
      ? validFuels[0]
      : validFuels.includes(currentFuel)
        ? currentFuel
        : "";

  const matchingTrans = nextFuel
    ? combos.filter((c) => c.fuel_type === nextFuel).map((c) => c.transmission)
    : [...new Set(combos.map((c) => c.transmission))];

  const nextTransmission =
    matchingTrans.length === 1
      ? matchingTrans[0]
      : matchingTrans.includes(currentTransmission)
        ? currentTransmission
        : "";

  return { fuelType: nextFuel, transmission: nextTransmission };
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  const [options, setOptions] = useState(null);
  const [insights, setInsights] = useState(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState("");
  const [serverWaking, setServerWaking] = useState(false);

  const [brand, setBrand] = useState("Toyota");
  const [model, setModel] = useState("Corolla");
  const [year, setYear] = useState("2020");
  const [mileage, setMileage] = useState(65000);
  const [fuelType, setFuelType] = useState("Petrol");
  const [transmission, setTransmission] = useState("Automatic");

  const [predicting, setPredicting] = useState(false);
  const [predictError, setPredictError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      setBootLoading(true);
      setBootError("");
      try {
        const [opts, ins] = await Promise.all([
          fetchOptions((slow) => active && setServerWaking(slow)),
          fetchInsights(),
        ]);
        if (!active) return;
        setOptions(opts);
        setInsights(ins);

        const defaultBrand = opts.brands.includes("Toyota") ? "Toyota" : opts.brands[0];
        const brandModels = opts.models_by_brand[defaultBrand] || [];
        const defaultModel = brandModels.includes("Corolla") ? "Corolla" : brandModels[0] || "";
        const synced = syncSelectionsForModel(opts, defaultBrand, defaultModel, fuelType, transmission);
        setBrand(defaultBrand);
        setModel(defaultModel);
        setFuelType(synced.fuelType);
        setTransmission(synced.transmission);
      } catch (err) {
        if (active) setBootError(err.message);
      } finally {
        if (active) setBootLoading(false);
      }
    }
    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  const availableModels = options?.models_by_brand?.[brand] || [];
  const controlsLocked = bootLoading || !options || !model;
  const modelCombos = options?.valid_combinations?.[brand]?.[model] || [];
  const validFuelsForModel = new Set(modelCombos.map((c) => c.fuel_type));
  const validTransForSelection = new Set(
    (fuelType ? modelCombos.filter((c) => c.fuel_type === fuelType) : modelCombos).map(
      (c) => c.transmission
    )
  );

  function handleBrandChange(nextBrand) {
    setBrand(nextBrand);
    const nextModels = options?.models_by_brand?.[nextBrand] || [];
    const nextModel = nextModels[0] || "";
    setModel(nextModel);
    const synced = syncSelectionsForModel(options, nextBrand, nextModel, fuelType, transmission);
    setFuelType(synced.fuelType);
    setTransmission(synced.transmission);
    setPredictError("");
  }

  function handleModelChange(nextModel) {
    setModel(nextModel);
    const synced = syncSelectionsForModel(options, brand, nextModel, fuelType, transmission);
    setFuelType(synced.fuelType);
    setTransmission(synced.transmission);
    setPredictError("");
  }

  function handleFuelSelect(nextFuel) {
    setFuelType(nextFuel);
    const matchingTrans = modelCombos
      .filter((c) => c.fuel_type === nextFuel)
      .map((c) => c.transmission);
    if (matchingTrans.length === 1) {
      setTransmission(matchingTrans[0]);
    } else if (!matchingTrans.includes(transmission)) {
      setTransmission("");
    }
    setPredictError("");
  }

  function handleMileageChange(rawValue) {
    if (rawValue === "") {
      setMileage("");
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isNaN(parsed)) {
      setMileage(Math.max(0, Math.min(500000, Math.round(parsed))));
    }
  }

  async function runPrediction(payload) {
    setPredicting(true);
    setPredictError("");
    try {
      const data = await predictPrice(payload, setServerWaking);
      setResult(data);
    } catch (err) {
      setPredictError(err.message);
    } finally {
      setPredicting(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    const numericYear = Number(year);
    const numericMileage = mileage === "" ? -1 : Number(mileage);

    if (!brand || !model) {
      setPredictError("Please select both a car brand and model.");
      return;
    }
    if (!fuelType || !transmission) {
      setPredictError("Please select an available fuel type and transmission for this model.");
      return;
    }
    if (!Number.isInteger(numericYear) || numericYear < 1985 || numericYear > 2026) {
      setPredictError("Model year must be a whole number between 1985 and 2026.");
      return;
    }
    if (Number.isNaN(numericMileage) || numericMileage < 0 || numericMileage > 500000) {
      setPredictError("Mileage must be between 0 and 500,000 km.");
      return;
    }

    runPrediction({
      brand,
      model,
      year: numericYear,
      mileage_km: numericMileage,
      fuel_type: fuelType,
      transmission,
    });
  }

  function handleQuickFill(preset) {
    setBrand(preset.brand);
    setModel(preset.model);
    setYear(String(preset.year));
    setMileage(preset.mileage_km);
    setFuelType(preset.fuel_type);
    setTransmission(preset.transmission);
    runPrediction({
      brand: preset.brand,
      model: preset.model,
      year: preset.year,
      mileage_km: preset.mileage_km,
      fuel_type: preset.fuel_type,
      transmission: preset.transmission,
    });
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 transition-colors duration-200 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200/80 bg-white/80 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
              PakWheels Market Valuation
            </p>
            <h1 className="text-lg font-bold tracking-tight text-zinc-950 sm:text-xl dark:text-white">
              Used-Car Price Estimator
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700"
          >
            {darkMode ? <SunIcon /> : <MoonIcon />}
            <span>{darkMode ? "Light" : "Dark"}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {serverWaking && (
          <div
            role="status"
            className="mb-6 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <span className="h-2 w-2 animate-ping rounded-full bg-amber-500" />
            <span>
              Server is waking up — free hosting sleeps after inactivity, so the first request can take 20–40 seconds.
            </span>
          </div>
        )}

        {bootError && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
          >
            {bootError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <form
              onSubmit={handleSubmit}
              noValidate
              className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="mb-6">
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Vehicle Details
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Select your car specifications to estimate its fair market selling price in PKR.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="brand-select" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Brand
                  </label>
                  <select
                    id="brand-select"
                    value={brand}
                    disabled={bootLoading || !options}
                    onChange={(e) => handleBrandChange(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 transition focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {(options?.brands || [brand]).map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="model-select" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Model
                  </label>
                  <select
                    id="model-select"
                    value={model}
                    disabled={bootLoading || availableModels.length === 0}
                    onChange={(e) => handleModelChange(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 transition focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {(availableModels.length > 0 ? availableModels : [model]).map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="year-input" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Model Year (1985–2026)
                  </label>
                  <input
                    id="year-input"
                    type="number"
                    min={1985}
                    max={2026}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm tabular-nums text-zinc-900 transition focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>

                <div>
                  <label htmlFor="mileage-number" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Mileage (km driven)
                  </label>
                  <input
                    id="mileage-number"
                    type="number"
                    min={0}
                    max={500000}
                    step={500}
                    value={mileage}
                    onChange={(e) => handleMileageChange(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm tabular-nums text-zinc-900 transition focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <label htmlFor="mileage-slider">Adjust mileage</label>
                  <span className="tabular-nums font-medium text-zinc-700 dark:text-zinc-300">
                    {Number(mileage || 0).toLocaleString()} km
                  </span>
                </div>
                <input
                  id="mileage-slider"
                  type="range"
                  min={0}
                  max={350000}
                  step={1000}
                  value={Math.min(350000, Number(mileage || 0))}
                  onChange={(e) => handleMileageChange(e.target.value)}
                  className="mt-2 h-2 w-full cursor-pointer appearance-none rounded-lg bg-zinc-200 accent-emerald-600 dark:bg-zinc-800 dark:accent-emerald-500"
                />
                <div className="mt-1 flex justify-between text-[11px] text-zinc-400 tabular-nums">
                  <span>0 km</span>
                  <span>175,000 km</span>
                  <span>350,000+ km</span>
                </div>
              </div>

              <fieldset className="mt-6" disabled={controlsLocked}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <legend className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Fuel Type
                  </legend>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    {controlsLocked ? "Select a model first" : "Unavailable options: Not available for this model"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(options?.fuel_types || ["Petrol", "Hybrid", "Diesel", "PHEV", "Electric", "CNG", "LPG"]).map(
                    (fuel) => {
                      const available = !controlsLocked && validFuelsForModel.has(fuel);
                      const active = available && fuelType === fuel;
                      return (
                        <button
                          key={fuel}
                          type="button"
                          disabled={!available}
                          title={!available ? "Not available for this model" : undefined}
                          aria-pressed={active}
                          onClick={() => handleFuelSelect(fuel)}
                          className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                            !available
                              ? "cursor-not-allowed border-zinc-200 bg-zinc-100 text-zinc-400 opacity-50 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-600"
                              : active
                                ? "border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-zinc-950"
                                : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-zinc-600"
                          }`}
                        >
                          {fuel}
                        </button>
                      );
                    }
                  )}
                </div>
              </fieldset>

              <fieldset className="mt-6" disabled={controlsLocked}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <legend className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Transmission
                  </legend>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    Used in place of missing condition grade in PakWheels data
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {(options?.transmissions || ["Automatic", "Manual"]).map((item) => {
                    const available = !controlsLocked && validTransForSelection.has(item);
                    const active = available && transmission === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        disabled={!available}
                        title={!available ? "Not available for this model" : undefined}
                        aria-pressed={active}
                        onClick={() => {
                          setTransmission(item);
                          setPredictError("");
                        }}
                        className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          !available
                            ? "cursor-not-allowed border-zinc-200 bg-zinc-100 text-zinc-400 opacity-50 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-600"
                            : active
                              ? "border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-zinc-950"
                              : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-zinc-600"
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <button
                type="submit"
                disabled={bootLoading || predicting}
                className="mt-7 w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400 dark:focus-visible:ring-offset-zinc-900"
              >
                {predicting ? "Estimating Price..." : "Estimate Selling Price"}
              </button>
            </form>
          </div>

          <div className="space-y-6 lg:col-span-5">
            <PriceResult
              result={result}
              loading={predicting}
              error={predictError}
              onQuickFill={handleQuickFill}
            />
            <FeatureImportanceChart
              items={insights?.feature_importance}
              loading={bootLoading}
            />
            <ModelSummary
              insights={insights}
              loading={bootLoading}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
