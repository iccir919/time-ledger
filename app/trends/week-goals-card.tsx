import { stripeOf } from "@/components/goal-meter";
import { formatHours } from "@/lib/hours";
import type { GoalRow, GoalTile } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

// "Week goals": each category with a goal or limit, one tile per week with "done / goal".
// Every tile fills by how much of that week's goal was reached, so a miss shows by how much.
// Same marks as the bars: solid when met (or within the limit), outlined when missed, striped
// over a limit. This week's outline is dashed, since it isn't over.
export default function WeekGoalsCard({ rows, weeks }: { rows: GoalRow[]; weeks: TrendWeek[] }) {
  // With many weeks the tiles get narrow, so they show just the done hours (hover has the goal)
  const showGoal = weeks.length <= 8;
  const columns = `repeat(${weeks.length}, minmax(${showGoal ? "5.5rem" : "3.25rem"}, 1fr))`;

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Week goals</h2>
      <p className="mt-0.5 text-sm text-stone-500">Each week&apos;s done hours against that week&apos;s goal or limit</p>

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
                    · {row.latest.direction === "at_most" ? "limit" : "goal"}{" "}
                    {weeks.some((week, index) => week.isCurrent && row.tiles[index]) ? "this week" : "last set"}{" "}
                    {formatHours(row.latest.goal)}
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
                  <Tile
                    key={weeks[index].weekStart}
                    tile={tile}
                    color={row.color}
                    week={weeks[index]}
                    showGoal={showGoal}
                  />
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
          <span
            className="h-2.5 w-3.5 rounded-sm border-[1.5px] border-stone-500"
            style={{ background: "linear-gradient(to right, #78716c40 50%, transparent 50%)" }}
          />
          Missed, filled as far as it got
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

function Tile({
  tile,
  color,
  week,
  showGoal,
}: {
  tile: GoalTile;
  color: string;
  week: TrendWeek;
  showGoal: boolean;
}) {
  const base = "flex h-8 items-center justify-center rounded-md text-xs font-medium tabular-nums box-border";
  if (!tile) {
    return <div className={`${base} bg-stone-50 font-normal text-stone-300`} title={`${week.label}: no goal`}>{showGoal ? "no goal" : ""}</div>;
  }
  const isLimit = tile.direction === "at_most";
  const title = `${week.isCurrent ? "This week (so far)" : week.label}: ${formatHours(tile.done)} done, ${
    isLimit ? "limit" : "goal"
  } ${formatHours(tile.goal)}`;
  const text = (light: boolean) =>
    showGoal ? (
      <>
        {formatHours(tile.done)}
        <span className={`font-normal ${light ? "text-white/80" : "text-stone-500"}`}>&nbsp;/ {formatHours(tile.goal)}</span>
      </>
    ) : (
      formatHours(tile.done)
    );

  // Over a limit: striped, even this week (it can't come back under)
  if (isLimit && tile.done > tile.goal) {
    return (
      <div className={`${base} text-white`} style={{ background: stripeOf(color), textShadow: "0 0 3px rgba(0,0,0,.45)" }} title={title}>
        {text(true)}
      </div>
    );
  }
  // Met (or a finished week within its limit): solid
  if (!week.isCurrent && tile.met) {
    return (
      <div className={`${base} text-white`} style={{ backgroundColor: color, textShadow: "0 0 2px rgba(0,0,0,.25)" }} title={title}>
        {text(true)}
      </div>
    );
  }
  // Missed, or this week so far: outlined, filled as far as it got toward the goal (a limit not
  // passed yet fills toward the limit). This week's outline is dashed.
  const share = tile.goal > 0 ? Math.min(tile.done / tile.goal, 1) * 100 : tile.met ? 100 : 0;
  return (
    <div
      className={`${base} text-stone-800`}
      style={{
        border: `1.5px ${week.isCurrent ? "dashed" : "solid"} ${color}`,
        background: `linear-gradient(to right, ${color}40 ${share}%, transparent ${share}%)`,
      }}
      title={title}
    >
      {text(false)}
    </div>
  );
}
