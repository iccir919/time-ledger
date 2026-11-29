import Link from "next/link";
import GoalMeter, { meterLabel } from "@/components/goal-meter";
import { formatHours } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";
import { loadTrackingStart } from "@/lib/tracking-start";
import { getWeek, type MonthGrid, type Week } from "@/lib/week";
import { loadWeekGoals, type WeekGoal } from "@/lib/week-goals";
import { planHref } from "./plan-top-bar";

type MonthGridViewProps = {
  userId: string;
  timeZone: string;
  month: MonthGrid;
};

type WeekState = "untracked" | "past" | "current" | "future";

// Plan → Month: each of the month's weeks with each category's done time against that week's
// goal, as the same bar Week uses. Read-only: goals and hours are set in Week. A week belongs
// to the month its Thursday is in, so every week shows in exactly one month.
export default async function MonthGridView({ userId, timeZone, month }: MonthGridViewProps) {
  const supabase = await createClient();

  // The month's weeks: the grid's rows of 7 days whose Thursday is in this month
  const weeks: Week[] = [];
  for (let index = 0; index < month.days.length; index += 7) {
    if (month.days[index + 3].date.slice(0, 7) === month.monthKey) {
      weeks.push(getWeek(timeZone, month.days[index].date));
    }
  }

  const [groupsResult, trackingStart, ...weekGoals] = await Promise.all([
    supabase
      .from("category_groups")
      .select("categories(id, name, color)")
      .order("sort_order")
      .order("sort_order", { referencedTable: "categories" }),
    loadTrackingStart(timeZone),
    ...weeks.map((week) => loadWeekGoals(userId, timeZone, week)),
  ]);
  if (groupsResult.error) {
    throw new Error(groupsResult.error.message);
  }

  // Weeks before tracking started weren't tracked (with nothing tracked yet, weeks show as usual)
  const weekStates: WeekState[] = weeks.map((week) =>
    trackingStart !== null && week.weekStart < trackingStart
      ? "untracked"
      : week.days[6].date < month.today
        ? "past"
        : week.days[0].date > month.today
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

  // One week's bar: done, plan still ahead (this week and later), a finished week's shortfall
  // as missed
  const meterFor = (entry: WeekGoal | undefined, state: WeekState) => {
    const target = entry?.goal ?? null;
    const isLimit = entry?.direction === "at_most";
    const done = entry?.done ?? 0;
    const ahead = state === "current" || state === "future" ? (entry?.ahead ?? 0) : 0;
    const missed = state === "past" && target !== null && !isLimit ? Math.max(0, target - done) : 0;
    return { target, isLimit, done, ahead, missed, text: meterLabel(done, ahead, target, isLimit) };
  };

  // A row per category with a goal or done time in any of the month's tracked weeks
  const rows = (groupsResult.data ?? [])
    .flatMap((group) => group.categories)
    .map((category) => {
      const cells = weeks.map((_, index) => meterFor(weekGoals[index][category.id], weekStates[index]));
      const tracked = cells.filter((_, index) => weekStates[index] !== "untracked");
      const done = tracked.reduce((sum, cell) => sum + cell.done, 0);

      // Finished weeks with a goal, and how many hit it (a goal reached, a limit kept)
      const judged = cells.filter((cell, index) => weekStates[index] === "past" && cell.target !== null);
      const hit = judged.filter((cell) => (cell.isLimit ? cell.done <= cell.target! + 0.005 : cell.done >= cell.target! - 0.005));

      // A month goal only when every tracked week's goal points the same way
      const withGoals = tracked.filter((cell) => cell.target !== null);
      const directions = new Set(withGoals.map((cell) => cell.isLimit));
      const monthTarget =
        withGoals.length > 0 && directions.size === 1
          ? { target: withGoals.reduce((sum, cell) => sum + cell.target!, 0), isLimit: withGoals[0].isLimit }
          : null;
      const monthText = monthTarget
        ? meterLabel(done, 0, monthTarget.target, monthTarget.isLimit)
        : { total: formatHours(done), note: "" };

      return {
        category,
        cells,
        done,
        monthTarget,
        monthText,
        summary: judged.length > 0 ? `${hit.length} of ${judged.length} ${judged.length === 1 ? "week" : "weeks"} hit` : null,
        show: withGoals.length > 0 || done > 0,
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

  const cellContent = (row: (typeof rows)[number], index: number, compact: boolean) => {
    const cell = row.cells[index];
    if (columns[index].state === "untracked") {
      return <span className="text-xs text-stone-400">Not tracked</span>;
    }
    return (
      <div className={compact ? "grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3" : ""}>
        {/* With no goal there's nothing to measure against, so just the hours */}
        {cell.target !== null ? (
          <GoalMeter
            height={compact ? 6 : 8}
            headroom
            color={row.category.color}
            done={cell.done}
            ahead={cell.ahead}
            missed={cell.missed}
            target={cell.target}
            isLimit={cell.isLimit}
          />
        ) : (
          <div className={compact ? "" : "h-2"} />
        )}
        <div className={`tabular-nums ${compact ? "text-right text-xs" : "mt-2 text-sm"}`}>
          <div className="font-medium">{cell.text.total}</div>
          <div className={`text-stone-500 ${compact ? "" : "h-4 text-xs"}`}>{cell.text.note}</div>
        </div>
      </div>
    );
  };

  return (
    <div className="mt-6">
      {/* Tablets and up: one table */}
      <div className="hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block">
        <table className="w-full min-w-[52rem] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-44" />
            {columns.map((column) => (
              <col key={column.week.weekStart} />
            ))}
            <col className="w-56" />
          </colgroup>
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th className="px-4 py-3 font-medium">Category</th>
              {columns.map((column) => (
                <th
                  key={column.week.weekStart}
                  className={`px-4 py-3 font-medium ${column.state === "current" ? "bg-sky-50 text-sky-800" : ""}`}
                >
                  <Link href={column.href} className="hover:underline">
                    Week of {column.label}
                  </Link>
                </th>
              ))}
              <th className="bg-stone-50 px-4 py-3 font-medium">Month</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.category.id} className="border-b border-stone-100 last:border-b-0">
                <td className="px-4 py-4 font-medium">
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                    <span className="truncate">{row.category.name}</span>
                  </span>
                </td>
                {columns.map((column, index) => (
                  <td
                    key={column.week.weekStart}
                    className={`px-4 py-4 ${column.state === "current" ? "bg-sky-50/60" : ""}`}
                  >
                    {cellContent(row, index, false)}
                  </td>
                ))}
                <td className="bg-stone-50 px-4 py-4">
                  <div className="text-sm font-semibold tabular-nums">{row.monthText.total}</div>
                  <div className="h-4 text-xs tabular-nums text-stone-500">{row.monthText.note}</div>
                  <div className="mt-1 h-4 text-xs text-stone-500">{row.summary}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: a card per category, one line per week */}
      <div className="space-y-3 md:hidden">
        {rows.map((row) => (
          <section key={row.category.id} className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 font-medium">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                <span className="truncate">{row.category.name}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold tabular-nums">{row.monthText.total}</span>
            </div>
            {row.summary && <p className="mt-1 text-xs text-stone-500">{row.summary}</p>}
            <ul className="mt-3 space-y-3">
              {columns.map((column, index) => (
                <li key={column.week.weekStart} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2">
                  <Link href={column.href} className="text-xs text-stone-500 hover:underline">
                    {column.label}
                  </Link>
                  {cellContent(row, index, true)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
