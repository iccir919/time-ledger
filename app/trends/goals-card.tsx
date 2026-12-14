import { formatHours } from "@/lib/hours";
import type { DayGoalStat, GoalRow, GoalTile } from "@/lib/trend-goals";
import type { TrendCategory, TrendWeek } from "@/lib/trends";
import { Dot, Key } from "./day-goals-card";

// Weeks shown in each row's little chart, the latest last (this week included)
const WEEKS_SHOWN = 5;
const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

type Row = {
  id: string;
  name: string;
  color: string;
  isLimit: boolean;
  goalRow: GoalRow | null;
  lastWeek: DayGoalStat | null;
};

// "How your goals are going": one line per goal or limit, with three parts:
// - last week, day by day: a dot per day (met, partly, missed, over a limit, or nothing set),
//   and how many days got there
// - the last 5 weeks: each week a small column filling toward its own goal (a limit's weeks
//   are just its hours)
// - this week so far, against its goal or limit
// On a computer it's one row; on a phone, the name and this week on top, the other two under.
export default function GoalsCard({
  categories,
  weeks,
  goalRows,
  dayGoals,
}: {
  categories: TrendCategory[];
  weeks: TrendWeek[];
  goalRows: GoalRow[];
  dayGoals: DayGoalStat[];
}) {
  // Last week: the latest finished week in the range
  const lastWeek = [...weeks].reverse().find((week) => !week.isCurrent) ?? null;
  const shownWeeks = weeks.slice(-WEEKS_SHOWN).map((week) => ({ week, index: weeks.indexOf(week) }));

  // Every category with a week goal or limit, then any with only day goals last week
  const rows: Row[] = [];
  for (const goalRow of goalRows) {
    rows.push({
      id: goalRow.id,
      name: goalRow.name,
      color: goalRow.color,
      isLimit: goalRow.latest.direction === "at_most",
      goalRow,
      lastWeek: dayGoals.find((stat) => stat.categoryId === goalRow.id && stat.weekStart === lastWeek?.weekStart) ?? null,
    });
  }
  for (const stat of dayGoals) {
    if (stat.weekStart !== lastWeek?.weekStart || rows.some((row) => row.id === stat.categoryId)) {
      continue;
    }
    const category = categories.find((candidate) => candidate.id === stat.categoryId);
    if (category) {
      rows.push({ id: category.id, name: category.name, color: category.color, isLimit: stat.isLimit, goalRow: null, lastWeek: stat });
    }
  }
  if (rows.length === 0) {
    return null;
  }

  return (
    <div>
      <div className="rounded-xl border border-stone-200 bg-white px-5">
        {rows.map((row) => {
          const current = weeks.findIndex((week) => week.isCurrent);
          const thisWeek = current >= 0 ? (row.goalRow?.tiles[current] ?? null) : null;
          return (
            <div
              key={row.id}
              className="grid grid-cols-[1fr_auto] items-end gap-x-4 gap-y-3 border-t border-stone-100 py-4 first:border-t-0 sm:grid-cols-[9rem_12rem_1fr_7rem] sm:items-center"
            >
              {/* Name */}
              <span className="flex min-w-0 items-center gap-2 self-start text-sm font-medium sm:self-center">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                <span className="truncate">{row.name}</span>
              </span>

              {/* This week so far (top right on a phone, last on a computer) */}
              <span className="self-start text-right sm:order-last sm:self-center">
                <span className="block text-[15px] font-semibold tabular-nums">
                  {thisWeek ? formatHours(thisWeek.done) : "–"}
                </span>
                <span className="block text-xs text-stone-500">
                  this week{thisWeek ? ` · ${row.isLimit ? "limit" : "goal"} ${formatHours(thisWeek.goal)}` : ""}
                </span>
              </span>

              {/* Last week, day by day */}
              <LastWeek stat={row.lastWeek} color={row.color} />

              {/* The last 5 weeks */}
              <Weeks row={row} shownWeeks={shownWeeks} />
            </div>
          );
        })}
      </div>
      <Key limits={rows.some((row) => row.isLimit)} />
    </div>
  );
}

// A dot per day of last week, with its letter, and how many days got there
function LastWeek({ stat, color }: { stat: DayGoalStat | null; color: string }) {
  if (!stat) {
    return <span className="text-xs text-stone-400">No day goals last week</span>;
  }
  return (
    <div>
      <div className="flex gap-1.5" aria-hidden="true">
        {stat.byDay.map((status, index) => (
          <span key={index} className="flex w-4 flex-col items-center gap-0.5">
            <Dot status={status} color={color} />
            <span className="text-[9px] leading-none text-stone-400">{LETTERS[index]}</span>
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-xs tabular-nums text-stone-500">
        last week · {stat.isLimit ? "within " : ""}
        {stat.daysMet} of {stat.days} days
      </p>
    </div>
  );
}

// The last 5 weeks as small columns. A goal's week is an outline at the goal's height, filled
// by the hours done; a limit's week is just its hours (striped past the limit). This week is
// lighter, since it isn't over. Week names show from sm up.
function Weeks({ row, shownWeeks }: { row: Row; shownWeeks: { week: TrendWeek; index: number }[] }) {
  const HEIGHT = 40;
  const tiles = shownWeeks.map(({ week, index }) => ({ week, tile: row.goalRow?.tiles[index] ?? null }));
  if (tiles.every(({ tile }) => tile === null)) {
    return <span className="text-xs text-stone-400 sm:text-left">No week goals yet</span>;
  }
  const top = Math.max(0.25, ...tiles.map(({ tile }) => (tile ? Math.max(tile.done, tile.goal) : 0)));
  const px = (hours: number) => (hours / top) * HEIGHT;

  return (
    <div className="justify-self-end sm:justify-self-start">
      <div className="flex items-end gap-1.5 sm:gap-4">
        {tiles.map(({ week, tile }) => (
          <div key={week.weekStart} className="flex flex-col items-center">
            <div
              className="flex w-3.5 items-end sm:w-7"
              style={{ height: HEIGHT, opacity: week.isCurrent ? 0.55 : 1 }}
              title={tile ? `${week.label}: ${formatHours(tile.done)} of ${formatHours(tile.goal)}` : `${week.label}: no goal`}
            >
              <WeekColumn tile={tile} color={row.color} px={px} />
            </div>
            <span className="mt-1 hidden whitespace-nowrap text-[10px] text-stone-400 sm:block">
              {week.isCurrent ? "This wk" : week.label}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-right text-xs text-stone-500 sm:hidden">last {tiles.length} weeks</p>
    </div>
  );
}

function WeekColumn({ tile, color, px }: { tile: GoalTile; color: string; px: (hours: number) => number }) {
  if (!tile) {
    return <div className="h-0.5 w-full rounded-full bg-stone-200" />;
  }
  if (tile.direction === "at_most") {
    const over = tile.done > tile.goal + 0.005;
    return (
      <div
        className="w-full rounded-[3px]"
        style={{
          height: Math.max(px(tile.done), 2),
          backgroundColor: tile.done > 0 && !over ? color : undefined,
          backgroundImage: over ? `repeating-linear-gradient(135deg, ${color} 0 3px, ${color}55 3px 6px)` : undefined,
          ...(tile.done <= 0 ? { backgroundColor: "#e7e5e4" } : {}),
        }}
      />
    );
  }
  return (
    <div
      className="box-border flex w-full items-end overflow-hidden rounded-[3px]"
      style={{ height: Math.max(px(tile.goal), 2), border: `1.5px solid ${color}` }}
    >
      <div className="w-full" style={{ height: `${Math.min(tile.done / (tile.goal || 1), 1) * 100}%`, backgroundColor: color }} />
    </div>
  );
}
