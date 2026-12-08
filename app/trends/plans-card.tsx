import { formatHours } from "@/lib/hours";
import type { PlanRates } from "@/lib/trend-goals";

const ACCENT = "#2f6f68";
// Week rows shown, newest first
const MAX_WEEK_ROWS = 8;

const rateOf = (happened: number, missed: number) =>
  happened + missed > 0 ? Math.round((happened / (happened + missed)) * 100) : null;

// "Planned blocks": how much planned time happened, this week large, then a row for each week
// of the range (newest first) and each category. Only shown once there are two weeks of answers.
export default function PlansCard({ rates }: { rates: PlanRates }) {
  const current = rates.weeks.find((week) => week.isCurrent) ?? rates.weeks[rates.weeks.length - 1];
  const currentRate = rateOf(current.happened, current.missed);

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Planned blocks</h2>
      <p className="mt-0.5 text-sm text-stone-500">How much of your planned time happened</p>

      <div className="mt-4 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {currentRate === null ? "–" : `${currentRate}%`}
        </span>
        <span className="text-sm tabular-nums text-stone-500">
          {current.isCurrent ? "this week" : current.label} · {formatHours(current.happened)} of{" "}
          {formatHours(current.happened + current.missed)} planned
        </span>
      </div>
      {rates.waiting > 0 && (
        <p className="mt-1 text-xs text-stone-500">
          {rates.waiting} still to confirm in the Inbox, not counted yet
        </p>
      )}

      {/* Each week's rate as a row, newest first (the last 8 weeks, to keep the card short) */}
      <div className="mt-4">
        {[...rates.weeks]
          .reverse()
          .slice(0, MAX_WEEK_ROWS)
          .map((week) => {
            const planned = week.happened + week.missed;
            const rate = rateOf(week.happened, week.missed);
            return (
              <div
                key={week.weekStart}
                className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-3 py-1.5 text-sm sm:grid-cols-[minmax(0,9rem)_1fr_8rem]"
                title={`${week.label}: ${formatHours(week.happened)} of ${formatHours(planned)} planned happened`}
              >
                <span className={week.isCurrent ? "font-medium" : "text-stone-600"}>{week.label}</span>
                <span className="flex h-2 gap-0.5" aria-hidden="true">
                  {planned === 0 ? (
                    <span className="flex-1 rounded-[2px] bg-stone-100" />
                  ) : (
                    <>
                      {week.happened > 0 && (
                        <span className="rounded-[2px]" style={{ flexGrow: week.happened, backgroundColor: ACCENT }} />
                      )}
                      {week.missed > 0 && (
                        <span
                          className="box-border rounded-[2px]"
                          style={{ flexGrow: week.missed, border: `1.5px solid ${ACCENT}` }}
                        />
                      )}
                    </>
                  )}
                </span>
                <span className="text-right tabular-nums">
                  {rate === null ? "–" : `${rate}%`}{" "}
                  <span className="hidden text-stone-500 sm:inline">
                    · {formatHours(week.happened)} of {formatHours(planned)}
                  </span>
                </span>
              </div>
            );
          })}
      </div>

      {rates.categories.length > 0 && (
        <div className="mt-4 border-t border-stone-100 pt-1">
          {rates.categories.map((category) => {
            const planned = category.happened + category.missed;
            const rate = rateOf(category.happened, category.missed) ?? 0;
            return (
              <div
                key={category.id}
                className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-3 border-b border-stone-100 py-2.5 text-sm last:border-b-0 sm:grid-cols-[minmax(0,9rem)_1fr_8rem]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                  <span className="truncate">{category.name}</span>
                </span>
                <span className="flex h-2 gap-0.5" aria-hidden="true">
                  {category.happened > 0 && (
                    <span className="rounded-[2px]" style={{ flexGrow: category.happened, backgroundColor: category.color }} />
                  )}
                  {category.missed > 0 && (
                    <span
                      className="box-border rounded-[2px]"
                      style={{ flexGrow: category.missed, border: `1.5px solid ${category.color}` }}
                    />
                  )}
                </span>
                <span className="text-right tabular-nums">
                  {rate}%{" "}
                  <span className="hidden text-stone-500 sm:inline">
                    · {formatHours(category.happened)} of {formatHours(planned)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-stone-500" />
          Happened
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border-[1.5px] border-stone-500" />
          Missed
        </span>
        <span className="text-stone-400">Categories: all the weeks shown</span>
      </div>
    </section>
  );
}
