"use client";

import { useState } from "react";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import { saveDayPlan, saveGoal } from "./actions";

export type WeekTableGoal = { goal: number; direction: GoalDirection };

type Category = { id: string; name: string; color: string };
type Day = { date: string; weekday: string; dayNumber: string };

type WeekTableProps = {
  weekStart: string;
  days: Day[];
  today: string;
  categories: Category[];
  // This week's goals by category ID (no entry: no goal)
  goals: Record<string, WeekTableGoal>;
  // Hours done last week by category ID, shown under each goal
  lastWeekDone: Record<string, number>;
  // Done and typed hours, keyed by "<categoryId>:<date>"
  actual: Record<string, number>;
  typed: Record<string, number>;
};

type Tone = "warn" | "good" | "quiet";
type Note = { text: string; tone: Tone };

const keyOf = (categoryId: string, date: string) => `${categoryId}:${date}`;
// 1.5 → "1.5", 2 → "2": a number without the "h"
const plain = (hours: number) => String(Number(hours.toFixed(2)));
// Below this, two hour counts are the same (floating point leftovers)
const EPSILON = 0.005;

const toneClasses: Record<Tone, string> = {
  warn: "bg-amber-50 text-amber-800",
  good: "bg-teal-50 text-teal-800",
  quiet: "bg-stone-100 text-stone-700",
};
const noteText: Record<Tone, string> = {
  warn: "text-amber-700",
  good: "text-teal-700",
  quiet: "text-stone-500",
};

type DayState = "past" | "today" | "future";

// What a day counts toward the week: done time on past days, the bigger of plan and done
// today, the plan on later days
function counted(state: DayState, plan: number, done: number) {
  return state === "past" ? done : state === "today" ? Math.max(plan, done) : plan;
}

// The week's one status per category:
// - a goal: "to place" (goal minus what's done or planned), or "short" once the week is over
// - a limit: "room" left under it, or "over"
function weekStatus(goal: WeekTableGoal | undefined, total: number, weekOver: boolean): Note | null {
  if (!goal) {
    return null;
  }
  if (goal.direction === "at_most") {
    const room = goal.goal - total;
    if (room < -EPSILON) {
      return { text: `${formatHours(-room)} over`, tone: "warn" };
    }
    return weekOver ? { text: "Under", tone: "good" } : { text: `${formatHours(room)} room`, tone: "quiet" };
  }
  const left = goal.goal - total;
  if (weekOver) {
    return left > EPSILON ? { text: `${formatHours(left)} short`, tone: "warn" } : { text: "Met", tone: "good" };
  }
  return left > EPSILON ? { text: `${formatHours(left)} to place`, tone: "warn" } : { text: "All placed", tone: "good" };
}

// A past day's note: plan time that didn't happen ("missed"), or time past a limit's plan ("over")
function pastNote(plan: number, done: number, direction: GoalDirection | undefined): Note | null {
  if (plan === 0) {
    return null;
  }
  if (direction === "at_most") {
    return done - plan > EPSILON ? { text: `${formatHours(done - plan)} over`, tone: "quiet" } : null;
  }
  return plan - done > EPSILON ? { text: `${formatHours(plan - done)} missed`, tone: "warn" } : null;
}

// "" is no value (null), a number of hours is that number, anything else is invalid (undefined)
function parseHours(text: string): number | null | undefined {
  const trimmed = text.trim().replace(/h$/i, "");
  if (trimmed === "") {
    return null;
  }
  const hours = Number(trimmed);
  return Number.isFinite(hours) && hours >= 0 ? hours : undefined;
}

// A small hours field that saves when it loses focus (or on Enter). Empty or 0 means none.
function HoursInput({
  value,
  onSave,
  label,
  placeholder = "+",
  className = "",
}: {
  value: number | null;
  onSave: (hours: number | null) => void;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value ? plain(value) : "");

  function commit() {
    const hours = parseHours(text);
    if (hours === undefined) {
      setText(value ? plain(value) : "");
      return;
    }
    const next = hours === 0 ? null : hours;
    setText(next ? plain(next) : "");
    if ((next ?? 0) !== (value ?? 0)) {
      onSave(next);
    }
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text}
      placeholder={placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      className={`h-9 rounded-md border border-stone-200 bg-white text-center text-sm tabular-nums placeholder:text-stone-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 ${className}`}
    />
  );
}

// Plan → Week: one row per category. The goal (with last week's done time), then each day,
// then the week's status. Past days show done of plan; today and later days take typed hours.
export default function WeekTable({
  weekStart,
  days,
  today,
  categories,
  goals: initialGoals,
  lastWeekDone,
  actual,
  typed,
}: WeekTableProps) {
  // Saved right away on screen, then on the server; put back if the save fails
  const [plans, setPlans] = useState(typed);
  const [goals, setGoals] = useState(initialGoals);
  // The min / max switch for categories without a goal yet
  const [pendingDirections, setPendingDirections] = useState<Record<string, GoalDirection>>({});
  const [error, setError] = useState<string | null>(null);

  const weekOver = days[days.length - 1].date < today;
  const stateOf = (date: string): DayState => (date < today ? "past" : date === today ? "today" : "future");
  const planOf = (categoryId: string, date: string) => plans[keyOf(categoryId, date)] ?? 0;
  const doneOf = (categoryId: string, date: string) => actual[keyOf(categoryId, date)] ?? 0;
  const directionFor = (categoryId: string) =>
    goals[categoryId]?.direction ?? pendingDirections[categoryId] ?? "at_least";

  async function savePlan(categoryId: string, date: string, hours: number | null) {
    const key = keyOf(categoryId, date);
    const before = plans[key];
    setError(null);
    setPlans((current) => ({ ...current, [key]: hours ?? 0 }));
    const result = await saveDayPlan(date, categoryId, hours);
    if (result.error) {
      setPlans((current) => ({ ...current, [key]: before ?? 0 }));
      setError(result.error);
    }
  }

  async function saveGoalFor(categoryId: string, hours: number | null, direction: GoalDirection) {
    const before = goals[categoryId];
    setError(null);
    setGoals((current) => {
      const next = { ...current };
      // Like the server: no hours, or 0 as a goal, means no goal; a 0h limit is kept
      if (hours === null || (hours === 0 && direction === "at_least")) {
        delete next[categoryId];
      } else {
        next[categoryId] = { goal: hours, direction: directionOf(hours, direction) };
      }
      return next;
    });
    const result = await saveGoal(weekStart, categoryId, hours, direction);
    if (result.error) {
      setGoals((current) => {
        const next = { ...current };
        if (before) {
          next[categoryId] = before;
        } else {
          delete next[categoryId];
        }
        return next;
      });
      setError(result.error);
    }
  }

  function toggleDirection(categoryId: string) {
    const next: GoalDirection = directionFor(categoryId) === "at_least" ? "at_most" : "at_least";
    const goal = goals[categoryId];
    if (goal) {
      saveGoalFor(categoryId, goal.goal, next);
    } else {
      setPendingDirections((current) => ({ ...current, [categoryId]: next }));
    }
  }

  // Everything each row needs, worked out once for both layouts
  const rows = categories.map((category) => {
    const goal = goals[category.id];
    const direction = directionFor(category.id);
    const cells = days.map((day) => {
      const state = stateOf(day.date);
      const plan = planOf(category.id, day.date);
      const done = doneOf(category.id, day.date);
      return {
        day,
        state,
        plan,
        done,
        counts: counted(state, plan, done),
        note: state === "past" ? pastNote(plan, done, goal?.direction) : null,
      };
    });
    const total = cells.reduce((sum, cell) => sum + cell.counts, 0);
    return { category, goal, direction, cells, status: weekStatus(goal, total, weekOver) };
  });

  // Each day's hours across categories, counted the same way as the statuses
  const dayTotals = days.map((_, index) => rows.reduce((sum, row) => sum + row.cells[index].counts, 0));

  const goalControls = (row: (typeof rows)[number], compact: boolean) => (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => toggleDirection(row.category.id)}
        aria-label={`${row.category.name}: ${row.direction === "at_most" ? "a limit (max)" : "a goal (min)"}. Switch`}
        className="h-9 w-12 shrink-0 rounded-md border border-stone-200 bg-white text-center text-xs font-medium text-stone-600 hover:bg-stone-50"
      >
        {row.direction === "at_most" ? "max" : "min"}
      </button>
      <HoursInput
        key={`${row.category.id}:${row.goal?.goal ?? ""}`}
        value={row.goal?.goal ?? null}
        onSave={(hours) => saveGoalFor(row.category.id, hours, row.direction)}
        label={`${row.category.name} goal for the week, in hours`}
        placeholder="-"
        className={compact ? "w-14" : "w-16"}
      />
      <span className="text-xs text-stone-500">h</span>
    </div>
  );

  const lastWeekText = (categoryId: string) => `last wk ${formatHours(lastWeekDone[categoryId] ?? 0)}`;

  // One day's cell, for both layouts
  const dayCell = (row: (typeof rows)[number], cell: (typeof rows)[number]["cells"][number], compact: boolean) => {
    if (cell.state === "past") {
      return (
        <div className={compact ? "text-xs" : "text-sm"}>
          {cell.plan > 0 ? (
            <div className="tabular-nums">
              <span className="font-medium">{plain(cell.done)}</span>
              <span className="text-stone-500"> of {compact ? plain(cell.plan) : formatHours(cell.plan)}</span>
            </div>
          ) : cell.done > 0 ? (
            <div className="tabular-nums">{formatHours(cell.done)}</div>
          ) : (
            <div className="text-stone-400">-</div>
          )}
          {/* Always there on wide screens, empty or not, so the row keeps its height */}
          {!compact && <div className={`h-4 text-xs ${cell.note ? noteText[cell.note.tone] : ""}`}>{cell.note?.text}</div>}
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-0.5">
        <HoursInput
          key={`${row.category.id}:${cell.day.date}:${cell.plan}`}
          value={cell.plan || null}
          onSave={(hours) => savePlan(row.category.id, cell.day.date, hours)}
          label={`${row.category.name} on ${cell.day.weekday} ${cell.day.dayNumber}, in hours`}
          className={compact ? "w-full" : "w-14"}
        />
        {cell.state === "today" && cell.done > 0 && (
          <div className="text-xs text-stone-500 tabular-nums">{plain(cell.done)} done</div>
        )}
      </div>
    );
  };

  return (
    <div className="mt-6">
      {error && (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>
      )}

      {/* Tablets and up: one table */}
      <div className="hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block">
        {/* Fixed column widths, so changing a goal or its min / max never moves anything */}
        <table className="w-full min-w-[60rem] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-44" />
            <col className="w-44" />
            {days.map((day) => (
              <col key={day.date} />
            ))}
            <col className="w-32" />
          </colgroup>
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-3 py-3 font-medium">Goal</th>
              {days.map((day) => (
                <th
                  key={day.date}
                  className={`px-2 py-3 text-center font-medium ${day.date === today ? "bg-sky-50 text-sky-800" : ""}`}
                >
                  {day.weekday} {day.dayNumber}
                  {day.date === today && <span className="block text-[11px] font-normal">Today</span>}
                </th>
              ))}
              <th className="px-4 py-3 text-right font-medium">Week</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.category.id} className="border-b border-stone-100">
                <td className="px-4 py-3 font-medium">
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                    <span className="truncate">{row.category.name}</span>
                  </span>
                </td>
                <td className="px-3 py-3">
                  {goalControls(row, false)}
                  <div className="mt-1 text-xs text-stone-500">{lastWeekText(row.category.id)}</div>
                </td>
                {row.cells.map((cell) => (
                  <td
                    key={cell.day.date}
                    className={`px-2 py-3 text-center align-top ${cell.state === "today" ? "bg-sky-50/60" : ""}`}
                  >
                    {dayCell(row, cell, false)}
                  </td>
                ))}
                <td className="px-4 py-3 text-right">
                  {row.status && (
                    <span
                      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${toneClasses[row.status.tone]}`}
                    >
                      {row.status.text}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            <tr className="text-xs text-stone-500">
              <td className="px-4 py-3" colSpan={2}>
                Day total
              </td>
              {dayTotals.map((hours, index) => (
                <td
                  key={days[index].date}
                  className={`px-2 py-3 text-center tabular-nums ${days[index].date === today ? "bg-sky-50/60" : ""}`}
                >
                  {hours > 0 ? formatHours(hours) : "-"}
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Phones: a card per category, with the week as a strip of 7 days */}
      <div className="space-y-3 md:hidden">
        <div className="grid grid-cols-7 gap-1 px-3 text-center text-[11px] text-stone-500">
          {days.map((day) => (
            <div key={day.date} className={day.date === today ? "font-semibold text-sky-800" : ""}>
              {day.weekday.slice(0, 1)} {day.dayNumber}
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <section key={row.category.id} className="rounded-xl border border-stone-200 bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-medium">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.category.color }} />
                {row.category.name}
              </span>
              {row.status && (
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${toneClasses[row.status.tone]}`}>
                  {row.status.text}
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              {goalControls(row, true)}
              <span className="text-xs text-stone-500">{lastWeekText(row.category.id)}</span>
            </div>
            <div className="mt-3 grid grid-cols-7 gap-1 text-center">
              {row.cells.map((cell) => (
                <div
                  key={cell.day.date}
                  className={`flex min-h-11 items-center justify-center rounded-md ${
                    cell.state === "today"
                      ? "bg-sky-50"
                      : cell.note?.tone === "warn"
                        ? "bg-amber-50 text-amber-800"
                        : cell.state === "past"
                          ? "bg-stone-50"
                          : ""
                  }`}
                >
                  {dayCell(row, cell, true)}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
