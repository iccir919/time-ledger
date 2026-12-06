import type { CSSProperties } from "react";
import { stripeOf } from "@/components/goal-meter";
import { niceScale, pickLabels } from "@/lib/chart-scale";
import { formatHours } from "@/lib/hours";
import type { GoalRow, GoalTile } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

const CHART_HEIGHT = 140;
// With more weeks than this, the "16.5h / 20h" under each bar is left out (hover shows it)
const MAX_VALUE_LABELS = 8;

// "Week goals": a small chart per category with a goal or limit. Each bar is a week's done
// hours, and the black tick is that week's goal (goals are saved per week, so it can move).
// Met: solid past the tick. Missed: solid to the done hours, hollow up to the tick (dashed
// for this week, which isn't over). Over a limit: striped above it.
export default function WeekGoalsCard({ rows, weeks }: { rows: GoalRow[]; weeks: TrendWeek[] }) {
  const labels = pickLabels(weeks.length, weeks.findIndex((week) => week.isCurrent));
  const showValues = weeks.length <= MAX_VALUE_LABELS;
  const gap = weeks.length > 24 ? "gap-0.5" : weeks.length > 10 ? "gap-1.5" : "gap-4";
  const barWidth = weeks.length <= 10 ? "max-w-16" : "";

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Week goals</h2>
      <p className="mt-0.5 text-sm text-stone-500">Each week&apos;s done hours against that week&apos;s goal</p>

      {rows.map((row) => {
        const isLimit = row.latest.direction === "at_most";
        const currentIndex = weeks.findIndex((week) => week.isCurrent);
        const hasCurrent = currentIndex !== -1 && row.tiles[currentIndex] !== null;
        const { top, step } = niceScale(Math.max(...row.tiles.map((tile) => (tile ? Math.max(tile.done, tile.goal) : 0))));
        const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);

        return (
          <div key={row.id} className="mt-5 border-t border-stone-100 pt-4 first-of-type:border-t-0 first-of-type:pt-0">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2.5 shrink-0 self-center rounded-full" style={{ backgroundColor: row.color }} />
                <span className="truncate">{row.name}</span>
                <span className="shrink-0 text-xs text-stone-500">
                  · {isLimit ? "limit" : "goal"} {hasCurrent ? "this week" : "last set"} {formatHours(row.latest.goal)}
                </span>
              </span>
              {row.finished > 0 && (
                <span className="shrink-0 text-xs tabular-nums text-stone-500">
                  {isLimit ? "kept" : "met"} {row.met} of {row.finished}
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-[2.25rem_1fr]">
              <div className="relative text-[11px] tabular-nums text-stone-400" style={{ height: CHART_HEIGHT }}>
                {ticks.map((tick) => (
                  <span key={tick} className="absolute right-2 translate-y-1/2" style={{ bottom: `${(tick / top) * 100}%` }}>
                    {Number(tick.toFixed(2))}
                  </span>
                ))}
              </div>
              <div className="min-w-0">
                <div className="relative border-b border-l border-stone-300" style={{ height: CHART_HEIGHT }}>
                  {ticks.slice(1).map((tick) => (
                    <div
                      key={tick}
                      className="pointer-events-none absolute inset-x-0 border-t border-dashed border-stone-200"
                      style={{ bottom: `${(tick / top) * 100}%` }}
                    />
                  ))}
                  <div className={`absolute inset-0 flex items-end justify-around px-2 ${gap}`}>
                    {row.tiles.map((tile, index) => (
                      <GoalBar
                        key={weeks[index].weekStart}
                        tile={tile}
                        week={weeks[index]}
                        color={row.color}
                        top={top}
                        className={barWidth}
                      />
                    ))}
                  </div>
                </div>
                <div className={`flex justify-around px-2 pt-1.5 text-[11px] text-stone-500 ${gap}`}>
                  {weeks.map((week, index) => {
                    const tile = row.tiles[index];
                    return (
                      <span
                        key={week.weekStart}
                        className={`flex min-w-0 flex-1 flex-col items-center whitespace-nowrap text-center ${barWidth} ${
                          week.isCurrent ? "font-medium text-stone-700" : ""
                        }`}
                      >
                        {labels.has(index) ? week.label : ""}
                        {showValues && (
                          <span className="font-normal tabular-nums">
                            {tile ? (
                              <>
                                <span className="font-medium text-stone-900">{formatHours(tile.done)}</span>
                                <span className="text-stone-400"> / {formatHours(tile.goal)}</span>
                              </>
                            ) : (
                              <span className="text-stone-300">no goal</span>
                            )}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        <span className="flex items-center gap-1.5">
          <span className="h-[2.5px] w-3.5 rounded-full bg-stone-900" />
          That week&apos;s goal
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm bg-stone-500" />
          Done
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border-[1.5px] border-stone-500" />
          Missed
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm" style={{ background: stripeOf("#78716c") }} />
          Over a limit
        </span>
      </div>
    </section>
  );
}

// One week: the done hours as a bar, filled up to the goal when it fell short, and the goal's tick
function GoalBar({
  tile,
  week,
  color,
  top,
  className,
}: {
  tile: GoalTile;
  week: TrendWeek;
  color: string;
  top: number;
  className: string;
}) {
  if (!tile) {
    return <div className={`flex-1 ${className}`} title={`${week.label}: no goal`} />;
  }
  const isLimit = tile.direction === "at_most";
  const title = `${week.isCurrent ? "This week (so far)" : week.label}: ${formatHours(tile.done)} done, ${
    isLimit ? "limit" : "goal"
  } ${formatHours(tile.goal)}`;
  const pct = (hours: number) => `${(hours / top) * 100}%`;

  // The parts, bottom to top
  const parts: { hours: number; style: CSSProperties }[] = [];
  if (isLimit) {
    parts.push({ hours: Math.min(tile.done, tile.goal), style: { backgroundColor: color } });
    if (tile.done > tile.goal) {
      parts.push({ hours: tile.done - tile.goal, style: { background: stripeOf(color) } });
    }
  } else {
    parts.push({ hours: tile.done, style: { backgroundColor: color } });
    if (tile.done < tile.goal) {
      const edge = `1.5px ${week.isCurrent ? "dashed" : "solid"} ${color}`;
      parts.push({
        hours: tile.goal - tile.done,
        style: { borderTop: edge, borderLeft: edge, borderRight: edge, boxSizing: "border-box" },
      });
    }
  }
  const height = Math.max(tile.done, tile.goal);

  return (
    <div className={`relative flex h-full min-w-0 flex-1 flex-col justify-end ${className}`} title={title}>
      <div className="flex flex-col-reverse overflow-hidden rounded-t-[3px]" style={{ height: pct(height) }}>
        {parts
          .filter((part) => part.hours > 0)
          .map((part, index) => (
            <span key={index} style={{ flexGrow: part.hours, ...part.style }} />
          ))}
      </div>
      {/* The goal's tick, a little wider than the bar */}
      <span
        className="pointer-events-none absolute -inset-x-1 h-[2.5px] translate-y-1/2 rounded-full bg-stone-900"
        style={{ bottom: pct(tile.goal) }}
      />
    </div>
  );
}
