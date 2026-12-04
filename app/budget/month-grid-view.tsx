import { cookies } from "next/headers";
import Link from "next/link";
import { calendarStyle, stripeOf } from "@/components/goal-meter";
import HourLines, { linesFor } from "@/components/hour-lines";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import { loadCalendarTime } from "@/lib/calendar-plans";
import { doneSoFar, hoursByDay } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";
import { loadTrackingStart } from "@/lib/tracking-start";
import { getWeek, type MonthGrid, type Week } from "@/lib/week";
import { cardFold, FOLD_COOKIE, parseFolds } from "@/lib/folds";
import FoldCard from "./fold-card";
import { planHref } from "./plan-top-bar";

type MonthGridViewProps = {
  timeZone: string;
  month: MonthGrid;
};

type WeekState = "untracked" | "past" | "current" | "future";

// One day's bar: done (solid), the part of it past a limit (striped), or plan still ahead (gray)
type DayBar = { done: number; over: number; planned: number };

const EPSILON = 0.005;
const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

// Plan → Month: each category as a row of daily bars for the whole month, grouped by week, with
// each week's done against its goal underneath. Read-only: goals and hours are set in Week.
// A week belongs to the month its Thursday is in, so every week shows in exactly one month.
export default async function MonthGridView({ timeZone, month }: MonthGridViewProps) {
  const supabase = await createClient();
  // Phone cards folded before (remembered in a cookie)
  const folded = parseFolds((await cookies()).get(FOLD_COOKIE)?.value);

  // The month's weeks: the grid's rows of 7 days whose Thursday is in this month
  const weeks: Week[] = [];
  for (let index = 0; index < month.days.length; index += 7) {
    if (month.days[index + 3].date.slice(0, 7) === month.monthKey) {
      weeks.push(getWeek(timeZone, month.days[index].date));
    }
  }
  if (weeks.length === 0) {
    return null;
  }
  const allDays = weeks.flatMap((week) => week.days);
  const rangeStart = weeks[0].start;
  const rangeEnd = weeks[weeks.length - 1].end;

  const [groupsResult, trackingStart, goalsResult, eventsResult, dayPlansResult, calendar] = await Promise.all([
    supabase
      .from("category_groups")
      .select("categories(id, name, color)")
      .order("sort_order")
      .order("sort_order", { referencedTable: "categories" }),
    loadTrackingStart(timeZone),
    supabase
      .from("weekly_budgets")
      .select("category_id, week_start, goal, direction")
      .in(
        "week_start",
        weeks.map((week) => week.weekStart)
      ),
    supabase
      .from("events")
      .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
      .eq("tracked_calendars.hidden", false)
      .lt("start_at", rangeEnd.toISOString())
      .gt("end_at", rangeStart.toISOString()),
    supabase
      .from("daily_plans")
      .select("category_id, plan_date, planned_hours")
      .gte("plan_date", allDays[0].date)
      .lte("plan_date", allDays[allDays.length - 1].date),
    // Calendar time not done yet per category per day: planned ahead, and Plan blocks to confirm
    loadCalendarTime({ start: rangeStart, end: rangeEnd, days: allDays }),
  ]);
  for (const result of [groupsResult, goalsResult, eventsResult, dayPlansResult]) {
    if (result.error) {
      throw new Error(result.error.message);
    }
  }

  const today = month.today;
  // Done hours per category per day (events that have started, in full)
  const actual = hoursByDay(
    doneSoFar(eventsResult.data ?? []).map((event) => ({
      categoryId: event.category_id,
      startAt: event.start_at,
      endAt: event.end_at,
    })),
    allDays
  ).total;
  // Planned: calendar time not done yet (planned ahead and to confirm). Day goals (typed) are
  // goals, not planned time, so they don't add to it.
  const plannedOf = (key: string) => (calendar.planned[key] ?? 0) + (calendar.toConfirm[key] ?? 0);
  const goals = new Map<string, { goal: number; isLimit: boolean }>();
  for (const row of goalsResult.data ?? []) {
    const goal = Number(row.goal);
    goals.set(`${row.category_id}:${row.week_start}`, {
      goal,
      isLimit: directionOf(goal, row.direction as GoalDirection) === "at_most",
    });
  }

  // Weeks before tracking started weren't tracked (with nothing tracked yet, weeks show as usual)
  const weekStates: WeekState[] = weeks.map((week) =>
    trackingStart !== null && week.weekStart < trackingStart
      ? "untracked"
      : week.days[6].date < today
        ? "past"
        : week.days[0].date > today
          ? "future"
          : "current"
  );
  const weekLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const columns = weeks.map((week, index) => ({
    week,
    state: weekStates[index],
    label: weekLabel.format(week.start),
    href: planHref("week", week.weekStart),
  }));

  const rows = (groupsResult.data ?? [])
    .flatMap((group) => group.categories)
    .map((category) => {
      const cells = weeks.map((week, index) => {
        const state = weekStates[index];
        const goal = goals.get(`${category.id}:${week.weekStart}`) ?? null;
        if (state === "untracked") {
          return { state, goal, bars: [] as DayBar[], done: 0, planned: 0 };
        }
        let used = 0;
        const bars: DayBar[] = week.days.map((day) => {
          const key = `${category.id}:${day.date}`;
          if (day.date > today) {
            return { done: 0, over: 0, planned: plannedOf(key) };
          }
          const done = actual[key] ?? 0;
          const before = used;
          used += done;
          // For a limit, the part of a day past the week's limit
          const over = goal?.isLimit ? Math.max(0, used - Math.max(goal.goal, before)) : 0;
          return { done: done - over, over, planned: day.date === today ? plannedOf(key) : 0 };
        });
        return {
          state,
          goal,
          bars,
          done: bars.reduce((sum, bar) => sum + bar.done + bar.over, 0),
          planned: bars.reduce((sum, bar) => sum + bar.planned, 0),
        };
      });

      const tracked = cells.filter((cell) => cell.state !== "untracked");
      // The row's scale: its tallest day, so its bars compare
      const tallest = Math.max(0, ...tracked.flatMap((cell) => cell.bars.map((bar) => bar.done + bar.over + bar.planned)));
      const planned = tracked.reduce((sum, cell) => sum + cell.planned, 0);
      const done = tracked.reduce((sum, cell) => sum + cell.done, 0);
      // Time past each week's own limit, added up (with a 0h limit, all of it)
      const over = tracked.reduce((sum, cell) => sum + cell.bars.reduce((total, bar) => total + bar.over, 0), 0);

      const withGoals = tracked.filter((cell) => cell.goal);

      return {
        category,
        cells,
        tallest,
        done,
        over,
        planned,
        show: withGoals.length > 0 || tracked.some((cell) => cell.done > 0 || cell.planned > 0),
      };
    })
    .filter((row) => row.show);

  if (rows.length === 0) {
    return (
      <p className="mt-6 rounded-xl border border-stone-200 bg-white p-6 text-sm text-stone-500">
        No goals or tracked time in this month yet.
      </p>
    );
  }

  // A week's 7 daily bars, on the row's scale
  const bars = (row: (typeof rows)[number], index: number, height: number) => {
    const cell = row.cells[index];
    const scale = row.tallest || 1;
    const px = (hours: number) => `${(hours / scale) * (height - 4)}px`;
    return (
      <div
        className="grid grid-cols-7 items-end gap-[3px] border-b border-stone-200"
        style={{ height }}
        aria-hidden="true"
      >
        {Array.from({ length: 7 }, (_, day) => {
          const bar = cell.bars[day];
          return (
            <div key={day} className="flex h-full flex-col justify-end">
              {bar && bar.over > 0 && (
                <div className="rounded-t-sm" style={{ height: px(bar.over), background: stripeOf(row.category.color) }} />
              )}
              {bar && bar.done > 0 && (
                <div
                  className={bar.over > 0 ? "" : "rounded-t-sm"}
                  style={{ height: px(bar.done), backgroundColor: row.category.color }}
                />
              )}
              {bar && bar.planned > 0 && (
                <div className="rounded-t-sm" style={{ height: px(bar.planned), ...calendarStyle(row.category.color) }} />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // A folded phone card's bar: one small bar per tracked week. With a goal it fills as the
  // goal gets done (gray for what's still planned); a limit gone over is striped; without
  // a goal it's the week's hours against the row's busiest week.
  const weekStrip = (row: (typeof rows)[number]) => {
    const tracked = row.cells.filter((cell) => cell.state !== "untracked");
    const busiest = Math.max(0, ...tracked.map((cell) => cell.done + cell.planned));
    const percent = (hours: number, of: number) => `${of > 0 ? Math.min(100, (hours / of) * 100) : 0}%`;
    return (
      <span className="grid gap-1" style={{ gridTemplateColumns: `repeat(${tracked.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {tracked.map((cell, index) => {
          const of = cell.goal ? cell.goal.goal : busiest;
          const over = cell.goal?.isLimit && cell.done > cell.goal.goal + EPSILON;
          return (
            <span key={index} className="flex h-1.5 overflow-hidden rounded-full bg-stone-100">
              {over ? (
                <span className="w-full" style={{ background: stripeOf(row.category.color) }} />
              ) : (
                <>
                  <span style={{ width: percent(cell.done, of), backgroundColor: row.category.color }} />
                  <span style={{ width: percent(cell.planned, Math.max(0.01, of)), ...calendarStyle(row.category.color) }} />
                </>
              )}
            </span>
          );
        })}
      </span>
    );
  };

  // Under a week's bars: one labelled line each (done, planned, the goal, anything past it),
  // with swatches that match the bars
  const weekText = (row: (typeof rows)[number], index: number, compact: boolean) => {
    const cell = row.cells[index];
    if (cell.state === "untracked") {
      return <div className={`text-stone-400 ${compact ? "text-xs" : "mt-2 text-sm"}`}>Not tracked</div>;
    }
    return (
      <HourLines
        className={compact ? "" : "mt-2.5"}
        color={row.category.color}
        lines={linesFor({
          done: cell.done,
          planned: cell.planned,
          target: cell.goal?.goal ?? null,
          isLimit: cell.goal?.isLimit ?? false,
        })}
      />
    );
  };

  return (
    <div className="mt-6">
      {/* Tablets and up: one table */}
      {/* Scrolls inside itself, so the header row can stay at the top while the rows scroll */}
      <div className="hidden max-h-[calc(100dvh-8rem)] overflow-auto rounded-xl border border-stone-200 bg-white md:block">
        <table className="w-full min-w-[60rem] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-40" />
            {columns.map((column) => (
              <col key={column.week.weekStart} />
            ))}
            <col className="w-44" />
          </colgroup>
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] bg-white px-4 py-3 align-top font-medium">Category</th>
              {columns.map((column) => (
                <th
                  key={column.week.weekStart}
                  className={`sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] px-4 pb-2 pt-3 font-medium ${column.state === "current" ? "bg-sky-50 text-sky-800" : "bg-white"}`}
                >
                  <Link href={column.href} className="hover:underline">
                    Week of {column.label}
                  </Link>
                  {/* Each day's letter opens that day */}
                  <div className="mt-1.5 grid grid-cols-7 gap-[3px] text-center text-[10px] font-normal text-stone-400">
                    {column.week.days.map((day, index) => (
                      <Link
                        key={day.date}
                        href={`/budget?view=day&date=${day.date}`}
                        aria-label={`Open ${day.date}`}
                        className="rounded hover:bg-stone-100 hover:text-stone-900"
                      >
                        {DAY_LETTERS[index]}
                      </Link>
                    ))}
                  </div>
                </th>
              ))}
              <th className="sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] bg-stone-50 px-4 py-3 align-top font-medium">Month</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.category.id} className="border-b border-stone-100 last:border-b-0">
                <td className="px-4 py-4 align-top">
                  <span className="mt-5 flex items-center gap-2 font-medium">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                    <span className="truncate">{row.category.name}</span>
                  </span>
                </td>
                {columns.map((column, index) => (
                  <td
                    key={column.week.weekStart}
                    className={`px-4 py-4 align-top ${column.state === "current" ? "bg-sky-50/60" : ""}`}
                  >
                    {bars(row, index, 52)}
                    {weekText(row, index, false)}
                  </td>
                ))}
                <td className="bg-stone-50 px-4 py-4 align-top">
                  {/* The month as one bar where the weeks' bars are, then done, planned and the
                      estimate. No goal here: goals can change from week to week, so each week
                      shows its own. */}
                  <div className="flex h-[52px] flex-col justify-end">
                    {/* Done within limits solid, past them striped, then planned */}
                    <div className="flex h-2.5 overflow-hidden rounded-full bg-stone-100">
                      <div
                        style={{
                          width: `${((row.done - row.over) / Math.max(row.done + row.planned, 1)) * 100}%`,
                          backgroundColor: row.category.color,
                        }}
                      />
                      <div
                        style={{
                          width: `${(row.over / Math.max(row.done + row.planned, 1)) * 100}%`,
                          background: stripeOf(row.category.color),
                        }}
                      />
                      <div
                        style={{
                          width: `${(row.planned / Math.max(row.done + row.planned, 1)) * 100}%`,
                          ...calendarStyle(row.category.color),
                        }}
                      />
                    </div>
                  </div>
                  <HourLines
                    className="mt-2.5"
                    color={row.category.color}
                    lines={[
                      ...linesFor({ done: row.done, planned: row.planned }),
                      ...(row.over > 0.005
                        ? [{ key: "over", label: "Over", hours: row.over, swatch: "stripe" as const }]
                        : []),
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: a card per category, each week its own block with a divider. Weeks before
          tracking fold into one line. */}
      <div className="space-y-3 md:hidden">
        {rows.map((row) => {
          const untracked = columns.filter((column) => column.state === "untracked");
          const rangeLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
          return (
            <FoldCard
              key={row.category.id}
              foldKey={cardFold(row.category.id)}
              folded={folded.includes(cardFold(row.category.id))}
              title={
                <>
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                  <span className="truncate">{row.category.name}</span>
                </>
              }
              numbers={
                <>
                  <span className="font-semibold text-stone-900">{formatHours(row.done)}</span>
                  {row.planned > 0 && <> · +{formatHours(row.planned)} planned</>}
                </>
              }
              bar={weekStrip(row)}
            >
              <div className="-mb-2.5">
                {untracked.length > 0 && (
                  <div className="border-t border-stone-100 py-2.5 text-xs text-stone-400">
                    {rangeLabel.format(untracked[0].week.start)} to{" "}
                    {rangeLabel.format(untracked[untracked.length - 1].week.days[6].start)} · Not tracked
                  </div>
                )}

                {columns.map((column, index) => {
                  if (column.state === "untracked") {
                    return null;
                  }
                  const cell = row.cells[index];
                  const past = cell.goal ? cell.done - cell.goal.goal : 0;
                  const note = [
                    past > EPSILON && cell.goal!.isLimit ? `${formatHours(past)} over` : "",
                    cell.planned > EPSILON ? `+${formatHours(cell.planned)} planned` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <div key={column.week.weekStart} className="border-t border-stone-100 py-3">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <Link
                          href={column.href}
                          className={`font-medium hover:underline ${column.state === "current" ? "text-sky-800" : ""}`}
                        >
                          Week of {column.label}
                          {column.state === "current" && " · now"}
                        </Link>
                        <span className="tabular-nums">
                          <span className="font-semibold">{formatHours(cell.done)}</span>
                          {/* Named next to its number: "of 19h goal", "of 0h limit" */}
                          {cell.goal && (
                            <span className="text-stone-500">
                              {" "}
                              of {formatHours(cell.goal.goal)} {cell.goal.isLimit ? "limit" : "goal"}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-2">{bars(row, index, 44)}</div>
                      <div className="mt-1 grid grid-cols-7 gap-[3px] text-center text-[10px] text-stone-400">
                        {column.week.days.map((day, dayIndex) => (
                          <Link key={day.date} href={`/budget?view=day&date=${day.date}`} aria-label={`Open ${day.date}`}>
                            {DAY_LETTERS[dayIndex]}
                          </Link>
                        ))}
                      </div>
                      {note && <p className="mt-1.5 text-xs text-stone-500">{note}</p>}
                    </div>
                  );
                })}
              </div>
            </FoldCard>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-2 rounded-sm bg-stone-500" />
          Done
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-2 rounded-sm bg-stone-300" />
          Plan
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-2 rounded-sm" style={{ background: stripeOf("#78716c") }} />
          Over a limit
        </span>
      </div>
    </div>
  );
}
