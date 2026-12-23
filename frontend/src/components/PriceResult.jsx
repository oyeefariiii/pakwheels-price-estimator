import { useEffect, useState } from "react";
import { formatPkr, formatShortPkr } from "../api";

export default function PriceResult({ result, loading, error, onQuickFill }) {
  const targetPrice = result?.predicted_price_pkr ?? 0;
  const [displayPrice, setDisplayPrice] = useState(0);

  useEffect(() => {
    if (!targetPrice) {
      setDisplayPrice(0);
      return;
    }

    const startValue = displayPrice || Math.round(targetPrice * 0.72);
    const duration = 450;
    const startTime = performance.now();
    let frameId = null;

    function tick(now) {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayPrice(Math.round(startValue + (targetPrice - startValue) * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);
    return () => {
      if (frameId) cancelAnimationFrame(frameId);
    };
  }, [targetPrice]);

  if (error) {
    return (
      <section
        aria-live="polite"
        className="rounded-2xl border border-red-200 bg-red-50/70 p-6 dark:border-red-900/60 dark:bg-red-950/30"
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-red-700 dark:text-red-400">
          Validation or Server Error
        </p>
        <p className="mt-2 text-sm text-red-800 dark:text-red-200">{error}</p>
      </section>
    );
  }

  if (loading) {
    return (
      <section
        aria-live="polite"
        className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="animate-pulse space-y-4">
          <div className="h-4 w-32 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-10 w-56 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-4 w-64 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
      </section>
    );
  }

  if (!result) {
    return (
      <section className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-6 dark:border-zinc-800 dark:bg-zinc-900/40">
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Price Estimate
        </p>
        <h2 className="mt-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Enter car details to see its estimated selling price
        </h2>
        <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
          Or try a common listing to preview how the estimator works:
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { label: "2020 Toyota Corolla", brand: "Toyota", model: "Corolla", year: 2020, mileage_km: 68000, fuel_type: "Petrol", transmission: "Automatic" },
            { label: "2022 Suzuki Alto", brand: "Suzuki", model: "Alto", year: 2022, mileage_km: 35000, fuel_type: "Petrol", transmission: "Manual" },
            { label: "2021 Honda Civic", brand: "Honda", model: "Civic", year: 2021, mileage_km: 52000, fuel_type: "Petrol", transmission: "Automatic" },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onQuickFill(preset)}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-emerald-500 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-emerald-400 dark:hover:text-emerald-300"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-live="polite"
      className="animate-reveal rounded-2xl border border-emerald-200/80 bg-white p-6 shadow-sm dark:border-emerald-900/60 dark:bg-zinc-900"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          Estimated Market Price
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          {result.input.year} {result.input.brand} {result.input.model}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-3xl font-bold tracking-tight text-zinc-950 tabular-nums sm:text-4xl dark:text-white">
          {formatPkr(displayPrice)}
        </p>
        <p className="mt-1 text-sm font-medium text-emerald-700 tabular-nums dark:text-emerald-400">
          ≈ {formatShortPkr(result.predicted_price_pkr)}
        </p>
      </div>

      <div className="mt-5 rounded-xl bg-zinc-50 p-4 dark:bg-zinc-950/60">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Typical Error Range (± test MAE)
          </span>
          <span className="text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
            {formatPkr(result.lower_bound_pkr)} – {formatPkr(result.upper_bound_pkr)}
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          {result.disclaimer}
        </p>
      </div>
    </section>
  );
}
