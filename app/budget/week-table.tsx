"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { directionOf, type GoalDirection } from "@/lib/goals";
import GoalMeter, { faintOf, stripeOf } from "@/components/goal-meter";
import HourLines, { linesFor } from "@/components/hour-lines";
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
  // Whether last week and this week were tracked (weeks before tracking started weren't)
  lastWeekTracked: boolean;
  weekTracked: boolean;
  // Done and typed hours, keyed by "<categoryId>:<date>"
  actual: Record<string, number>;
  typed: Record<string, number>;
};

const keyOf = (categoryId: string, date: string) => `${categoryId}:${date}`;
// 1.5 → "1.5", 2 → "2": a number without the "h"
const plain = (hours: number) => String(Number(hours.toFixed(2)));

type DayState = "past" | "today" | "future";

// What a day counts toward the week: done time on past days, the bigger of plan and done
// today, the plan on later days
function counted(state: DayState, plan: number, done: number) {
  return state === "past" ? done : state === "today" ? Math.max(plan, done) : plan;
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

// A small hours field that saves when it loses focus (or on Enter). Empty means none, and so
// does 0 unless allowZero is set (a 0h limit is a real limit).
function HoursInput({
  value,
  onSave,
  label,
  placeholder = "+",
  allowZero = false,
  className = "",
}: {
  value: number | null;
  onSave: (hours: number | null) => void;
  label: string;
  placeholder?: string;
  // Keep 0 as a real value (a 0h limit) instead of treating it as empty
  allowZero?: boolean;
  className?: string;
}) {
  const show = (hours: number | null) => (hours !== null && (hours > 0 || allowZero) ? plain(hours) : "");
  const [text, setText] = useState(show(value));

  function commit() {
    const hours = parseHours(text);
    if (hours === undefined) {
      setText(show(value));
      return;
    }
    const next = hours === 0 && !allowZero ? null : hours;
    setText(show(next));
    if (next !== value) {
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

// Plan → Week: one row per category, in three groups: goals, limits, and categories without a
// goal (folded away unless they have hours this week). Each row has the goal, then every day
// in the same shape (the plan, a bar, what was done), then the week as one bar against the goal.
export default function WeekTable({
  weekStart,
  days,
  today,
  categories,
  goals: initialGoals,
  lastWeekDone,
  lastWeekTracked,
  weekTracked,
  actual,
  typed,
}: WeekTableProps) {
  // Saved right away on screen, then on the server; put back if the save fails
  const [plans, setPlans] = useState(typed);
  const [goals, setGoals] = useState(initialGoals);
  // The min / max switch for categories without a goal yet
  const [pendingDirections, setPendingDirections] = useState<Record<string, GoalDirection>>({});
  const [error, setError] = useState<string | null>(null);
  // Phones: the day picked in each card, and which card's goal is being edited
  const [pickedDays, setPickedDays] = useState<Record<string, string>>({});
  const [goalOpen, setGoalOpen] = useState<string | null>(null);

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
    // used: the running total by the end of each day, for a limit's bars
    let used = 0;
    const cells = days.map((day) => {
      const state = stateOf(day.date);
      const plan = planOf(category.id, day.date);
      const done = doneOf(category.id, day.date);
      used += done;
      return { day, state, plan, done, used, counts: counted(state, plan, done) };
    });
    // The week: done so far, and plan still ahead (the rest of today's plan, then later days)
    const done = cells.reduce((sum, cell) => sum + cell.done, 0);
    const ahead = cells.reduce(
      (sum, cell) =>
        sum + (cell.state === "future" ? cell.plan : cell.state === "today" ? Math.max(0, cell.plan - cell.done) : 0),
      0
    );
    // Once the week is over, a goal's shortfall shows as missed
    const missed = weekOver && goal && goal.direction === "at_least" ? Math.max(0, goal.goal - done) : 0;
    const hasHours = cells.some((cell) => cell.plan > 0 || cell.done > 0);
    // The row's biggest day, so its day bars share one scale and their lengths compare
    const dayScale = Math.max(0, ...cells.map((cell) => Math.max(cell.plan, cell.done)));
    return { category, goal, direction, cells, done, ahead, missed, hasHours, dayScale };
  });
  type Row = (typeof rows)[number];
  type Cell = Row["cells"][number];

  const groups = [
    { key: "goals", title: "Goals", rows: rows.filter((row) => row.goal?.direction === "at_least") },
    { key: "limits", title: "Limits", rows: rows.filter((row) => row.goal?.direction === "at_most") },
    { key: "none", title: "No goal", rows: rows.filter((row) => !row.goal) },
  ].filter((group) => group.rows.length > 0);

  // "No goal" starts open only when one of its categories has hours this week
  const [noGoalOpen, setNoGoalOpen] = useState(() => rows.some((row) => !row.goal && row.hasHours));
  const isOpen = (key: string) => key !== "none" || noGoalOpen;

  // Each day's hours across categories: done on past days, the bigger of plan and done today,
  // the plan on later days
  const dayTotals = days.map((_, index) => rows.reduce((sum, row) => sum + row.cells[index].counts, 0));

  const groupHeader = (group: (typeof groups)[number]) =>
    group.key === "none" ? (
      <button
        type="button"
        onClick={() => setNoGoalOpen((open) => !open)}
        aria-expanded={noGoalOpen}
        className="flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800"
      >
        <span aria-hidden="true" className={`inline-block transition-transform ${noGoalOpen ? "rotate-90" : ""}`}>
          ›
        </span>
        No goal ({group.rows.length})
      </button>
    ) : (
      <span className="text-xs font-medium text-stone-500">{group.title}</span>
    );

  const goalControls = (row: Row, compact: boolean) => (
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
        allowZero={row.direction === "at_most"}
        className={compact ? "w-14" : "w-16"}
      />
      <span className="text-xs text-stone-500">h</span>
      {/* Remove the goal in one click. The spot is always there, so nothing moves when it shows. */}
      <span className="flex size-7 shrink-0 items-center justify-center">
        {row.goal && (
          <button
            type="button"
            onClick={() => saveGoalFor(row.category.id, null, row.direction)}
            aria-label={`Remove ${row.category.name}'s ${row.direction === "at_most" ? "limit" : "goal"}`}
            title={row.direction === "at_most" ? "Remove limit" : "Remove goal"}
            className="flex size-7 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        )}
      </span>
    </div>
  );

  const lastWeekText = (categoryId: string) =>
    lastWeekTracked ? `last wk ${formatHours(lastWeekDone[categoryId] ?? 0)}` : "last wk not tracked";

  // One day, the same shape on every day: the plan (typed into today and later days), a bar of
  // done against it, and what was done
  const dayCell = (row: Row, cell: Cell, compact: boolean) => {
    const width = compact ? "w-full" : "w-14";
    const isLimit = row.goal?.direction === "at_most";
    if (cell.state === "past" && !weekTracked) {
      return <div className="text-xs text-stone-400">{compact ? "-" : "not tracked"}</div>;
    }
    // A limit: that day's hours, and the limit being used up (a running total against the
    // week's limit, its tick in every day, past it striped)
    if (isLimit && row.goal) {
      // A day with nothing: a dash and an empty bar, no running total
      const quiet = cell.state === "future" || cell.done === 0;
      const shown = quiet ? 0 : cell.used;
      return (
        <div className={`flex flex-col items-center gap-1.5 ${compact ? "w-full" : ""}`}>
          <div
            className={`flex h-9 ${width} items-center justify-center text-sm tabular-nums ${
              cell.done > 0 ? "text-stone-900" : "text-stone-400"
            }`}
          >
            {cell.state === "future" ? "" : cell.done > 0 ? formatHours(cell.done) : "-"}
          </div>
          <GoalMeter
            className={width}
            height={compact ? 5 : 6}
            headroom
            color={row.category.color}
            done={shown}
            target={quiet ? null : row.goal.goal}
            isLimit
            scaleTo={row.done}
          />
          <div className={`h-4 whitespace-nowrap tabular-nums text-stone-500 ${compact ? "text-[11px]" : "text-xs"}`}>
            {quiet ? "" : compact ? plain(shown) : `${plain(shown)} of ${plain(row.goal.goal)}`}
          </div>
        </div>
      );
    }
    return (
      <div className={`flex flex-col items-center gap-1.5 ${compact ? "w-full" : ""}`}>
        {cell.state === "past" ? (
          <div
            className={`flex h-9 ${width} items-center justify-center rounded-md border border-transparent bg-stone-100 text-sm tabular-nums ${
              cell.plan ? "text-stone-900" : "text-stone-400"
            }`}
          >
            {cell.plan ? plain(cell.plan) : "-"}
          </div>
        ) : (
          <HoursInput
            key={`${row.category.id}:${cell.day.date}:${cell.plan}`}
            value={cell.plan || null}
            onSave={(hours) => savePlan(row.category.id, cell.day.date, hours)}
            label={`${row.category.name} on ${cell.day.weekday} ${cell.day.dayNumber}, in hours`}
            className={width}
          />
        )}
        <GoalMeter
          className={width}
          height={compact ? 5 : 6}
          color={row.category.color}
          done={cell.done}
          target={cell.plan || null}
          isLimit={isLimit}
          missed={cell.state === "past" ? Math.max(0, cell.plan - cell.done) : 0}
          scaleTo={row.dayScale}
        />
        <div className={`h-4 whitespace-nowrap tabular-nums text-stone-500 ${compact ? "text-[11px]" : "text-xs"}`}>
          {cell.state === "future" || (cell.done === 0 && cell.plan === 0)
            ? ""
            : compact
              ? plain(cell.done)
              : `${plain(cell.done)} done`}
        </div>
      </div>
    );
  };

  // The week as one bar against the goal, then one labelled line each (done, planned, goal),
  // with swatches that match the bar
  const weekCell = (row: Row) => {
    if (!weekTracked) {
      return <span className="text-xs text-stone-500">Not tracked</span>;
    }
    const target = row.goal?.goal ?? null;
    const isLimit = row.goal?.direction === "at_most";
    const color = row.category.color;
    return (
      <div>
        <GoalMeter
          height={10}
          headroom
          color={color}
          done={row.done}
          ahead={row.ahead}
          missed={row.missed}
          target={target}
          isLimit={isLimit}
        />
        <HourLines
          className="mt-2.5"
          color={color}
          lines={linesFor({
            done: row.done,
            planned: row.ahead,
            missed: row.missed,
            target,
            isLimit,
            showPlannedWhenZero: !weekOver,
          })}
        />
      </div>
    );
  };

  const swatch = (category: Category) => (
    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: category.color }} />
  );

  // The day picked in each phone card (today by default, or the week's first day)
  const defaultDay = days.find((day) => day.date === today)?.date ?? days[0].date;
  const pickedFor = (categoryId: string) => pickedDays[categoryId] ?? defaultDay;
  const stepPlan = (row: Row, date: string, change: number) => {
    const current = planOf(row.category.id, date);
    const next = Math.max(0, Math.round((current + change) * 4) / 4);
    savePlan(row.category.id, date, next === 0 ? null : next);
  };

  // One phone card. A function, not a component, so its fields keep focus between renders.
  const phoneWeekCard = (row: Row) => {
    const isLimit = row.goal?.direction === "at_most";
    const color = row.category.color;
    const picked = row.cells.find((cell) => cell.day.date === pickedFor(row.category.id)) ?? row.cells[0];
    const CHART = 96;
    // One scale for the week's bars: the biggest day (its plan or what was done)
    const top = Math.max(0.25, ...row.cells.map((cell) => Math.max(cell.plan, cell.done)));
    const px = (hours: number) => `${(hours / top) * (CHART - 6)}px`;
    let used = 0;
    const bars = row.cells.map((cell) => {
      const untracked = cell.state === "past" && !weekTracked;
      if (untracked) {
        return { cell, done: 0, over: 0, missed: 0, planned: 0, mark: null as number | null };
      }
      if (isLimit && row.goal) {
        // A limit: the part of each day past the week's limit, striped
        const before = used;
        used += cell.done;
        const over = Math.max(0, used - Math.max(row.goal.goal, before));
        return { cell, done: cell.done - over, over, missed: 0, planned: 0, mark: null };
      }
      return {
        cell,
        done: cell.state === "future" ? 0 : cell.done,
        over: 0,
        missed: cell.state === "past" ? Math.max(0, cell.plan - cell.done) : 0,
        planned:
          cell.state === "future" ? cell.plan : cell.state === "today" ? Math.max(0, cell.plan - cell.done) : 0,
        mark: cell.plan > 0 ? cell.plan : null,
      };
    });
    const editable = !isLimit && picked.state !== "past";
    const pickedLabel = `${picked.day.weekday} ${picked.day.dayNumber}`;
    const pickedNote =
      picked.state === "past" && !weekTracked
        ? "Not tracked"
        : isLimit
          ? `${formatHours(picked.done)} done`
          : picked.state === "past"
            ? picked.plan > 0
              ? `${formatHours(picked.done)} done of ${formatHours(picked.plan)} planned`
              : `${formatHours(picked.done)} done`
            : picked.state === "today"
              ? `Planned · ${formatHours(picked.done)} done so far`
              : "Planned";

    return (
      <section className="space-y-3.5 rounded-2xl border border-stone-200 bg-white p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-base font-semibold">
            {swatch(row.category)}
            <span className="truncate">{row.category.name}</span>
          </span>
          <button
            type="button"
            onClick={() => setGoalOpen((open) => (open === row.category.id ? null : row.category.id))}
            aria-expanded={goalOpen === row.category.id}
            className="shrink-0 rounded-full border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600"
          >
            {row.goal ? `${row.direction === "at_most" ? "max" : "min"} ${formatHours(row.goal.goal)}` : "Set goal"}
          </button>
        </div>
        {goalOpen === row.category.id && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2">
            {goalControls(row, true)}
            <span className="text-xs text-stone-500">{lastWeekText(row.category.id)}</span>
          </div>
        )}

        {/* The daily chart: done solid, a past day's missed part faint, planned gray, over a
            limit striped, a line at each day's plan */}
        <div
          className="grid grid-cols-7 items-end gap-1.5 border-b border-stone-200 pb-0.5"
          style={{ height: CHART }}
          aria-hidden="true"
        >
          {bars.map((bar) => (
            <div key={bar.cell.day.date} className="relative flex h-full flex-col justify-end">
              {bar.missed > 0 && (
                <div className="rounded-t" style={{ height: px(bar.missed), background: faintOf(color) }} />
              )}
              {bar.over > 0 && <div className="rounded-t" style={{ height: px(bar.over), background: stripeOf(color) }} />}
              {bar.done > 0 && (
                <div
                  className={bar.missed > 0 || bar.over > 0 ? "" : "rounded-t"}
                  style={{ height: px(bar.done), backgroundColor: color }}
                />
              )}
              {bar.planned > 0 && <div className="rounded-t bg-stone-300" style={{ height: px(bar.planned) }} />}
              {bar.mark !== null && (
                <div
                  className="absolute -inset-x-0.5 h-0.5 rounded-full bg-stone-900"
                  style={{ bottom: `calc(${px(bar.mark)} + 2px)` }}
                />
              )}
            </div>
          ))}
        </div>
        <div className="-mt-2 grid grid-cols-7 gap-1.5">
          {row.cells.map((cell) => {
            const isPicked = cell.day.date === picked.day.date;
            return (
              <button
                key={cell.day.date}
                type="button"
                onClick={() => setPickedDays((current) => ({ ...current, [row.category.id]: cell.day.date }))}
                aria-pressed={isPicked}
                aria-label={`${cell.day.weekday} ${cell.day.dayNumber}`}
                className={`flex flex-col items-center rounded-lg py-1.5 ${isPicked ? "bg-sky-50" : ""} ${
                  cell.state === "today" ? "text-sky-800" : "text-stone-500"
                }`}
              >
                <span className="text-[11px]">{cell.day.weekday.slice(0, 1)}</span>
                <span className={`text-sm ${isPicked || cell.state === "today" ? "font-semibold" : ""}`}>
                  {cell.day.dayNumber}
                </span>
              </button>
            );
          })}
        </div>

        {/* The picked day: its plan to change (today and later), or what happened */}
        <div className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-stone-50 px-3 py-2">
          <div className="min-w-0 text-sm">
            <div className="font-medium">{pickedLabel}</div>
            <div className="text-xs text-stone-500">{pickedNote}</div>
          </div>
          {editable && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepPlan(row, picked.day.date, -0.25)}
                aria-label="Plan 15 minutes less"
                className="flex size-9 items-center justify-center rounded-full border border-stone-200 bg-white text-lg text-stone-600"
              >
                −
              </button>
              <HoursInput
                key={`${row.category.id}:${picked.day.date}:${picked.plan}`}
                value={picked.plan || null}
                onSave={(hours) => savePlan(row.category.id, picked.day.date, hours)}
                label={`${row.category.name} on ${pickedLabel}, in hours`}
                placeholder="0"
                className="w-14"
              />
              <button
                type="button"
                onClick={() => stepPlan(row, picked.day.date, 0.25)}
                aria-label="Plan 15 minutes more"
                className="flex size-9 items-center justify-center rounded-full border border-stone-200 bg-white text-lg text-stone-600"
              >
                +
              </button>
            </div>
          )}
        </div>

        {weekTracked ? (
          <HourLines
            columns={2}
            color={color}
            lines={linesFor({
              done: row.done,
              planned: row.ahead,
              missed: row.missed,
              target: row.goal?.goal ?? null,
              isLimit,
              showPlannedWhenZero: !weekOver,
            })}
          />
        ) : (
          <p className="text-xs text-stone-500">Not tracked</p>
        )}
      </section>
    );
  };

  return (
    <div className="mt-6">
      {error && (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>
      )}

      {/* Tablets and up: one table */}
      {/* Scrolls inside itself, so the header row can stay at the top while the rows scroll */}
      <div className="hidden max-h-[calc(100dvh-8rem)] overflow-auto rounded-xl border border-stone-200 bg-white md:block">
        {/* Fixed column widths, so changing a goal or its min / max never moves anything */}
        <table className="w-full min-w-[68rem] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-40" />
            <col className="w-52" />
            {days.map((day) => (
              <col key={day.date} />
            ))}
            <col className="w-52" />
          </colgroup>
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] bg-white px-4 py-3 font-medium">Category</th>
              <th className="sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] bg-white px-3 py-3 font-medium">Goal</th>
              {days.map((day) => (
                <th
                  key={day.date}
                  className={`sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] px-1 py-3 text-center font-medium ${day.date === today ? "bg-sky-50 text-sky-800" : "bg-white"}`}
                >
                  {/* Each date opens that day, with its events */}
                  <Link href={`/budget?view=day&date=${day.date}`} className="rounded px-1 hover:text-stone-900 hover:underline">
                    {day.weekday} {day.dayNumber}
                    {day.date === today && <span className="block text-[11px] font-normal">Today</span>}
                  </Link>
                </th>
              ))}
              <th className="sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--color-stone-200)] bg-white px-4 py-3 font-medium">Week</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.key}>
                <tr className="border-b border-stone-100 bg-stone-50/70">
                  <td colSpan={days.length + 3} className="px-4 py-2">
                    {groupHeader(group)}
                  </td>
                </tr>
                {isOpen(group.key) &&
                  group.rows.map((row) => (
                    <tr key={row.category.id} className="border-b border-stone-100">
                      <td className="px-4 py-3 font-medium">
                        <span className="flex items-center gap-2">
                          {swatch(row.category)}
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
                          className={`px-1 py-3 text-center ${cell.state === "today" ? "bg-sky-50/60" : ""}`}
                        >
                          <div className="flex justify-center">{dayCell(row, cell, false)}</div>
                        </td>
                      ))}
                      <td className="px-4 py-3">{weekCell(row)}</td>
                    </tr>
                  ))}
              </Fragment>
            ))}
            <tr className="text-xs text-stone-500">
              <td className="px-4 py-3" colSpan={2}>
                Day total
              </td>
              {dayTotals.map((hours, index) => (
                <td
                  key={days[index].date}
                  className={`px-1 py-3 text-center tabular-nums ${days[index].date === today ? "bg-sky-50/60" : ""}`}
                >
                  {hours > 0 ? formatHours(hours) : "-"}
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Phones: a card per category: a daily chart, one editor for the day you pick, then the
          week's numbers */}
      <div className="space-y-3 md:hidden">
        {groups.map((group) => (
          <div key={group.key} className="space-y-3">
            <div className="px-1 pt-2">{groupHeader(group)}</div>
            {isOpen(group.key) &&
              group.rows.map((row) => <Fragment key={row.category.id}>{phoneWeekCard(row)}</Fragment>)}
          </div>
        ))}
      </div>
    </div>
  );
}
