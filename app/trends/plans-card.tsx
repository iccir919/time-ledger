import { formatHours } from "@/lib/hours";
import type { PlanRates } from "@/lib/trend-goals";

const ACCENT = "#2f6f68";
// Week rows shown, newest first
const MAX_WEEK_ROWS = 8;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const rateOf = (happened: number, missed: number) =>
  happened + missed > 0 ? Math.round((happened / (happened + missed)) * 100) : null;

// "Planned blocks": how much planned time happened, large at the top, then a row for each week
// of the range (newest first). On Trends the top number is this week; on a category's page
// (category given) it's the whole range, in that category's color. Only shown once there are
// two weeks of answers.
export default function PlansCard({
  rates,
  category,
}: {
  rates: PlanRates;
  category?: { name: string; color: string };
}) {
  const color = category?.color ?? ACCENT;
  const current = rates.weeks.find((week) => week.isCurrent) ?? rates.weeks[rates.weeks.length - 1];
  const head = category
    ? {
        happened: sum(rates.weeks.map((week) => week.happened)),
        missed: sum(rates.weeks.map((week) => week.missed)),
        // The weeks counted start at the first confirmation, which can be after the range starts
        label: `since the week of ${rates.weeks[0].label}`,
      }
    : { happened: current.happened, missed: current.missed, label: current.isCurrent ? "this week" : current.label };
  const headRate = rateOf(head.happened, head.missed);

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Planned blocks</h2>
      <p className="mt-0.5 text-sm text-stone-500">
        How much of your planned {category ? category.name : "time"} happened
      </p>

      <div className="mt-4 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {headRate === null ? "–" : `${headRate}%`}
        </span>
        <span className="text-sm tabular-nums text-stone-500">
          {head.label} · {formatHours(head.happened)} of {formatHours(head.happened + head.missed)} planned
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
                        <span className="rounded-[2px]" style={{ flexGrow: week.happened, backgroundColor: color }} />
                      )}
                      {week.missed > 0 && (
                        <span
                          className="box-border rounded-[2px]"
                          style={{ flexGrow: week.missed, border: `1.5px solid ${color}` }}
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

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-stone-500" />
          Happened
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border-[1.5px] border-stone-500" />
          Missed
        </span>
      </div>
    </section>
  );
}
