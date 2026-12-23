import { formatShortPkr } from "../api";

export default function ModelSummary({ insights, loading }) {
  if (loading || !insights) return null;

  const { selected_model, test_metrics, model_comparisons, cleaning, dataset } = insights;
  const r2Pct = (test_metrics.r2 * 100).toFixed(1);

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
        How reliable is this model?
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
        Our tuned <span className="font-semibold text-zinc-900 dark:text-white">{selected_model}</span>{" "}
        pipeline explains <span className="font-semibold text-emerald-700 dark:text-emerald-400">{r2Pct}%</span>{" "}
        of price differences across {cleaning.clean_rows.toLocaleString()} cleaned PakWheels listings
        (scraped {dataset.scraped_date}). On unseen test cars, estimates are typically within{" "}
        <span className="font-semibold text-zinc-900 dark:text-white">
          ±{formatShortPkr(test_metrics.mae_pkr)}
        </span>
        .
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <th className="py-2 pr-3 font-medium">Model (5-fold CV)</th>
              <th className="py-2 px-3 text-right font-medium">CV MAE</th>
              <th className="py-2 pl-3 text-right font-medium">CV R²</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {model_comparisons.map((row) => {
              const isSelected = row.name === selected_model;
              return (
                <tr
                  key={row.name}
                  className={isSelected ? "bg-emerald-50/50 font-medium dark:bg-emerald-950/20" : ""}
                >
                  <td className="py-2 pr-3 text-zinc-800 dark:text-zinc-200">
                    {row.name}
                    {isSelected && (
                      <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                        Selected
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                    {formatShortPkr(row.cv_mae_pkr)}
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                    {row.cv_r2.toFixed(3)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
