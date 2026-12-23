export default function FeatureImportanceChart({ items, loading }) {
  if (loading) {
    return (
      <section className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="animate-pulse space-y-3">
          <div className="h-4 w-36 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-3 w-full rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-3 w-5/6 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-3 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
      </section>
    );
  }

  if (!items || items.length === 0) return null;

  const maxPct = Math.max(...items.map((item) => item.relative_pct), 1);

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          What affects price
        </h2>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          Permutation importance
        </span>
      </div>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        Measured on the held-out test set by how much R² drops when each feature is shuffled.
      </p>

      <div className="mt-5 space-y-3.5" role="list" aria-label="Feature importance breakdown">
        {items.map((item) => {
          const widthPct = Math.max(4, Math.round((item.relative_pct / maxPct) * 100));
          return (
            <div key={item.feature} role="listitem" className="group">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  {item.label}
                </span>
                <span className="font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                  {item.relative_pct}%
                  <span className="ml-1.5 font-normal text-zinc-400 dark:text-zinc-500">
                    (ΔR² {item.importance_r2_drop.toFixed(2)})
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-500 ease-out group-hover:bg-emerald-500 dark:bg-emerald-500 dark:group-hover:bg-emerald-400"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
