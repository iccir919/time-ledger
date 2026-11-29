import Link from "next/link";
import type { GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";
import { getWeek, type MonthGrid, type Week } from "@/lib/week";
import { loadWeekGoals, type WeekGoal } from "@/lib/week-goals";
import { planHref } from "./plan-top-bar";

type MonthGridViewProps = {
  userId: string;
  timeZone: string;
  month: MonthGrid;
};

type Tone = "warn" | "good" | "quiet";
type Note = { text: string; tone: Tone };
type WeekState = "past" | "current" | "future";

const EPSILON = 0.005;
const plain = (hours: number) => String(Number(hours.toFixed(2)));

const noteText: Record<Tone, string> = {
  warn: "text-amber-700",
  good: "text-teal-700",
  quiet: "text-stone-500",
};

// One week's result for one category. Only a finished week gets a verdict.
function weekNote(entry: WeekGoal | undefined, state: WeekState): Note | null {
  const goal = entry?.goal ?? null;
  const done = entry?.done ?? 0;
  if (state === "future") {
    return goal !== null ? { text: "Upcoming", tone: "quiet" } : null;
  }
  if (state === "current") {
    return goal !== null || done > 0 ? { text: "In progress", tone: "quiet" } : null;
  }
  if (goal === null) {
    return done > 0 ? { text: "No goal", tone: "quiet" } : null;
  }
  if (entry!.direction === "at_most") {
    return done - goal > EPSILON ? { text: `${formatHours(done - goal)} over`, tone: "warn" } : { text: "Under", tone: "good" };
  }
  return goal - done > EPSILON ? { text: `${formatHours(goal - done)} short`, tone: "warn" } : { text: "Met", tone: "good" };
}

// How full a week's bar is: done against the goal (a 0h limit is full once anything is done)
function barShare(entry: WeekGoal | undefined) {
  if (!entry || entry.goal === null) {
    return 0;
  }
  if (entry.goal === 0) {
    return entry.done > 0 ? 1 : 0;
  }
  return Math.min(1, entry.done / entry.goal);
}

// "of 10h", "of 5h max", or just "h" without a goal
function goalSuffix(goal: number | null, direction: GoalDirection) {
  return goal === null ? "h" : ` of ${formatHours(goal)}${direction === "at_most" ? " max" : ""}`;
}

// Plan → Month: each of the month's weeks with each category's done time against that week's
// goal. Read-only: goals and hours are set in Week. A week belongs to the month its Thursday
// is in, so every week shows in exactly one month.
export default async function MonthGridView({ userId, timeZone, month }: MonthGridViewProps) {
  const supabase = await createClient();

  // The month's weeks: the grid's rows of 7 days whose Thursday is in this month
  const weeks: Week[] = [];
  for (let index = 0; index < month.days.length; index += 7) {
    if (month.days[index + 3].date.slice(0, 7) === month.monthKey) {
      weeks.push(getWeek(timeZone, month.days[index].date));
    }
  }

  const [groupsResult, ...weekGoals] = await Promise.all([
    supabase
      .from("category_groups")
      .select("categories(id, name, color)")
      .order("sort_order")
      .order("sort_order", { referencedTable: "categories" }),
    ...weeks.map((week) => loadWeekGoals(userId, timeZone, week)),
  ]);
  if (groupsResult.error) {
    throw new Error(groupsResult.error.message);
  }

  const weekStates: WeekState[] = weeks.map((week) =>
    week.days[6].date < month.today ? "past" : week.days[0].date > month.today ? "future" : "current"
  );
  const weekLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const columns = weeks.map((week, index) => ({
    week,
    state: weekStates[index],
    label: weekLabel.format(week.start),
    href: planHref("week", week.weekStart),
  }));

  // A row per category with a goal or done time in any of the month's weeks
  const rows = (groupsResult.data ?? [])
    .flatMap((group) => group.categories)
    .map((category) => {
      const cells = weeks.map((_, index) => {
        const entry = weekGoals[index][category.id];
        return {
          entry,
          note: weekNote(entry, weekStates[index]),
          share: barShare(entry),
        };
      });
      const done = cells.reduce((sum, cell) => sum + (cell.entry?.done ?? 0), 0);

      // Finished weeks with a goal, and how many hit it
      const judged = cells.filter((cell, index) => weekStates[index] === "past" && cell.entry?.goal != null);
      const onTarget = judged.filter((cell) => cell.note?.tone === "good").length;

      // A month goal only when every week's goal points the same way
      const withGoals = cells.filter((cell) => cell.entry?.goal != null);
      const directions = new Set(withGoals.map((cell) => cell.entry!.direction));
      const monthGoal =
        withGoals.length > 0 && directions.size === 1
          ? { goal: withGoals.reduce((sum, cell) => sum + cell.entry!.goal!, 0), direction: [...directions][0] }
          : null;

      return {
        category,
        cells,
        done,
        monthGoal,
        summary: judged.length > 0 ? `${onTarget} of ${judged.length} weeks on target` : null,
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

  return (
    <div className="mt-6">
      {/* Tablets and up: one table */}
      <div className="hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block">
        <table className="w-full min-w-[48rem] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-44" />
            {columns.map((column) => (
              <col key={column.week.weekStart} />
            ))}
            <col className="w-44" />
          </colgroup>
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th className="px-4 py-3 font-medium">Category</th>
              {columns.map((column) => (
                <th
                  key={column.week.weekStart}
                  className={`px-3 py-3 font-medium ${column.state === "current" ? "bg-sky-50 text-sky-800" : ""}`}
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
                <td className="px-4 py-3 align-top font-medium">
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                    <span className="truncate">{row.category.name}</span>
                  </span>
                </td>
                {row.cells.map((cell, index) => (
                  <td
                    key={columns[index].week.weekStart}
                    className={`px-3 py-3 align-top ${columns[index].state === "current" ? "bg-sky-50/60" : ""}`}
                  >
                    <div className="tabular-nums">
                      {columns[index].state === "future" ? (
                        <span className="text-stone-400">-</span>
                      ) : (
                        <span className="font-medium">{plain(cell.entry?.done ?? 0)}</span>
                      )}
                      <span className="text-stone-500">
                        {goalSuffix(cell.entry?.goal ?? null, cell.entry?.direction ?? "at_least")}
                      </span>
                    </div>
                    <div className="my-1.5 h-1.5 max-w-36 overflow-hidden rounded-full bg-stone-100">
                      <div
                        className="h-full"
                        style={{ width: `${cell.share * 100}%`, backgroundColor: row.category.color }}
                      />
                    </div>
                    <div className={`h-4 text-xs ${cell.note ? noteText[cell.note.tone] : ""}`}>{cell.note?.text}</div>
                  </td>
                ))}
                <td className="bg-stone-50 px-4 py-3 align-top">
                  <div className="tabular-nums">
                    <span className="font-semibold">{plain(row.done)}</span>
                    <span className="text-stone-500">
                      {row.monthGoal ? goalSuffix(row.monthGoal.goal, row.monthGoal.direction) : "h"}
                    </span>
                  </div>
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
              <span className="shrink-0 text-sm tabular-nums">
                <span className="font-semibold">{plain(row.done)}</span>
                <span className="text-stone-500">
                  {row.monthGoal ? goalSuffix(row.monthGoal.goal, row.monthGoal.direction) : "h"}
                </span>
              </span>
            </div>
            {row.summary && <p className="mt-1 text-xs text-stone-500">{row.summary}</p>}
            <ul className="mt-3 space-y-2">
              {row.cells.map((cell, index) => (
                <li
                  key={columns[index].week.weekStart}
                  className="grid grid-cols-[3.5rem_minmax(0,1fr)_8.5rem] items-center gap-2 text-xs"
                >
                  <Link href={columns[index].href} className="text-stone-500 hover:underline">
                    {columns[index].label}
                  </Link>
                  <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full"
                      style={{ width: `${cell.share * 100}%`, backgroundColor: row.category.color }}
                    />
                  </div>
                  <span className={`text-right tabular-nums ${cell.note ? noteText[cell.note.tone] : "text-stone-400"}`}>
                    {columns[index].state === "future" ? "-" : formatHours(cell.entry?.done ?? 0)}
                    {cell.note && ` · ${cell.note.text}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
