import { stripeOf } from "@/components/goal-meter";
import { formatHours } from "@/lib/hours";
import type { GoalRow, GoalTile } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

// "Week goals": each category with a goal or limit, one tile per week with its done hours.
// Same marks as the bars: solid met (or within the limit), hollow missed, striped over a
// limit. This week is dashed and filled as far as it's got, since it isn't over.
export default function WeekGoalsCard({ rows, weeks }: { rows: GoalRow[]; weeks: TrendWeek[] }) {
  const columns = `repeat(${weeks.length}, minmax(3.25rem, 1fr))`;

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Week goals</h2>
      <p className="mt-0.5 text-sm text-stone-500">Did each week reach its goal, or stay within its limit</p>

      <div className="mt-4 overflow-x-auto">
        <div className="min-w-fit">
          <div className="grid items-center gap-2 pb-1 text-[11px] text-stone-500" style={{ gridTemplateColumns: columns }}>
            {weeks.map((week) => (
              <span key={week.weekStart} className={`text-center ${week.isCurrent ? "font-medium text-stone-700" : ""}`}>
                {week.label}
              </span>
            ))}
          </div>

          {rows.map((row) => (
            <div key={row.id} className="border-t border-stone-100 py-3 first-of-type:border-t-0">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 self-center rounded-full" style={{ backgroundColor: row.color }} />
                  <span className="truncate">{row.name}</span>
                  <span className="shrink-0 text-xs text-stone-500">
                    · {row.latest.direction === "at_most" ? "limit" : "goal"} {formatHours(row.latest.goal)}
                  </span>
                </span>
                {row.finished > 0 && (
                  <span className="shrink-0 text-xs tabular-nums text-stone-500">
                    {row.latest.direction === "at_most" ? "kept" : "met"} {row.met} of {row.finished}
                  </span>
                )}
              </div>
              <div className="mt-2 grid gap-2" style={{ gridTemplateColumns: columns }}>
                {row.tiles.map((tile, index) => (
                  <Tile key={weeks[index].weekStart} tile={tile} color={row.color} week={weeks[index]} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-stone-500" />
          Met, or within the limit
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border-[1.5px] border-stone-500" />
          Missed
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm" style={{ background: stripeOf("#78716c") }} />
          Over a limit
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border-[1.5px] border-dashed border-stone-500" />
          This week, so far
        </span>
      </div>
    </section>
  );
}

function Tile({ tile, color, week }: { tile: GoalTile; color: string; week: TrendWeek }) {
  const base = "flex h-8 items-center justify-center rounded-md text-xs font-medium tabular-nums box-border";
  if (!tile) {
    return <div className={`${base} bg-stone-50`} title={`${week.label}: no goal`} />;
  }
  const isLimit = tile.direction === "at_most";
  const title = `${week.label}: ${formatHours(tile.done)} done, ${isLimit ? "limit" : "goal"} ${formatHours(tile.goal)}`;

  // Over a limit shows striped, even this week (it can't come back under)
  if (isLimit && tile.done > tile.goal) {
    return (
      <div className={`${base} text-white`} style={{ background: stripeOf(color), textShadow: "0 0 3px rgba(0,0,0,.45)" }} title={title}>
        {formatHours(tile.done)}
      </div>
    );
  }
  if (week.isCurrent) {
    // Filled as far as it's got toward the goal (a limit not yet passed just shows its hours)
    const share = isLimit || tile.goal === 0 ? 0 : Math.min(tile.done / tile.goal, 1) * 100;
    return (
      <div
        className={base}
        style={{
          border: `1.5px dashed ${color}`,
          background: `linear-gradient(to right, ${color}33 ${share}%, transparent ${share}%)`,
        }}
        title={title}
      >
        {formatHours(tile.done)}
      </div>
    );
  }
  return tile.met ? (
    <div className={`${base} text-white`} style={{ backgroundColor: color, textShadow: "0 0 2px rgba(0,0,0,.25)" }} title={title}>
      {formatHours(tile.done)}
    </div>
  ) : (
    <div className={`${base} text-stone-700`} style={{ border: `1.5px solid ${color}` }} title={title}>
      {formatHours(tile.done)}
    </div>
  );
}
