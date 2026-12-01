"use client";

import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { cardFold, sectionFold } from "@/lib/folds";
import GoalMeter, { missedStyle, stripeOf } from "@/components/goal-meter";
import HourLines, { linesFor } from "@/components/hour-lines";
import { formatHours } from "@/lib/hours";
import { saveDayPlan, saveGoal } from "./actions";
import FoldCard from "./fold-card";
import { useFolds } from "./use-folds";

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
  // Hours on the Plan calendar per category per day. A day's plan is the larger of these and
  // the hours typed.
  calendar: Record<string, number>;
  // Sections and cards folded before (remembered in a cookie), e.g. "s:none", "c:<id>"
  folded: string[];
};

const keyOf = (categoryId: string, date: string) => `${categoryId}:${date}`;
// 1.5 → "1.5", 2 → "2": a number without the "h"
const plain = (hours: number) => String(Number(hours.toFixed(2)));

// The Week column's numbers sit on one grid of four, so rows line up. Each keeps at least 3rem
// and never wraps; a narrow window scrolls the table instead.
const WEEK_NUMBERS = "grid grid-cols-[repeat(4,minmax(3rem,1fr))] gap-2 whitespace-nowrap tabular-nums";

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
  unit = false,
  bare = false,
  shown,
  hint,
  className = "",
}: {
  value: number | null;
  onSave: (hours: number | null) => void;
  label: string;
  placeholder?: string;
  // Keep 0 as a real value (a 0h limit) instead of treating it as empty
  allowZero?: boolean;
  // Show "3h" rather than "3" (typing "3" or "3h" both work)
  unit?: boolean;
  // No border or height of its own, for sitting inside a box that has them
  bare?: boolean;
  // What the field shows while not being edited, when that differs from what was typed (a day's
  // plan can be larger than its typed hours, from the calendar). Editing starts from value.
  shown?: number | null;
  // The grey hint while editing an empty field (e.g. the calendar's hours)
  hint?: string;
  className?: string;
}) {
  const show = (hours: number | null) =>
    hours !== null && (hours > 0 || allowZero) ? `${plain(hours)}${unit ? "h" : ""}` : "";
  const [text, setText] = useState(show(value));
  const [focused, setFocused] = useState(false);
  // Phones' number keypads have no Enter key, and tapping elsewhere often doesn't leave the
  // field, so a Save button shows while there's an unsaved change
  const changed = focused && text !== show(value);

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

  const input = (
    <input
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      aria-label={label}
      value={focused || shown === undefined ? text : show(shown)}
      placeholder={focused && hint ? hint : placeholder}
      onChange={(event) => setText(event.target.value)}
      onFocus={() => {
        setText(show(value));
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      className={`text-center text-sm tabular-nums placeholder:text-stone-400 focus:outline-none ${
        bare
          ? "border-0 bg-transparent p-0"
          : "h-9 rounded-md border border-stone-200 bg-white focus:border-accent focus:ring-2 focus:ring-accent/30"
      } ${className}`}
    />
  );

  if (bare) {
    return input;
  }
  return (
    <span className="flex items-center gap-1.5">
      {input}
      {changed && (
        <button
          type="button"
          // Keep the field focused until the tap lands, then leave it: leaving saves (once) and
          // closes the keyboard
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
          className="h-9 shrink-0 rounded-md bg-accent px-3 text-sm font-medium text-white"
        >
          Save
        </button>
      )}
    </span>
  );
}

// Plan → Week: one row per category, in three groups: goals, limits, and categories without a
// goal. Each section folds, and on phones each category's card folds too. Each row has the goal, then every day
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
  calendar,
  folded,
}: WeekTableProps) {
  // Saved right away on screen, then on the server; put back if the save fails
  const [plans, setPlans] = useState(typed);
  const [goals, setGoals] = useState(initialGoals);
  // When the server sends new goals or plans (after "Copy last week's goals", or any save),
  // take them in. Without this the table kept what it had on first load until a refresh.
  const [fromServer, setFromServer] = useState({ typed, initialGoals });
  if (fromServer.typed !== typed || fromServer.initialGoals !== initialGoals) {
    setFromServer({ typed, initialGoals });
    setPlans(typed);
    setGoals(initialGoals);
  }
  // The min / max switch for categories without a goal yet
  const [pendingDirections, setPendingDirections] = useState<Record<string, GoalDirection>>({});
  const [error, setError] = useState<string | null>(null);
  // A brief "Saved" beside the name of the row that was just edited. It sits in the page
  // rather than floating, because a floating one left copies behind when a phone scrolled.
  const [saved, setSaved] = useState<{ id: string; at: number } | null>(null);
  function showSaved(categoryId: string) {
    const at = Date.now();
    setSaved({ id: categoryId, at });
    setTimeout(() => setSaved((current) => (current?.at === at ? null : current)), 1500);
  }
  const savedMark = (categoryId: string) => (
    <span aria-live="polite" className="shrink-0 text-xs font-medium text-accent">
      {saved?.id === categoryId ? "✓ Saved" : ""}
    </span>
  );
  // Phones: the day picked in each card
  const [pickedDays, setPickedDays] = useState<Record<string, string>>({});

  const weekOver = days[days.length - 1].date < today;
  const stateOf = (date: string): DayState => (date < today ? "past" : date === today ? "today" : "future");
  // What was typed, what's on the calendar, and the day's plan: the larger of the two
  const typedOf = (categoryId: string, date: string) => plans[keyOf(categoryId, date)] ?? 0;
  const calendarOf = (categoryId: string, date: string) => calendar[keyOf(categoryId, date)] ?? 0;
  const planOf = (categoryId: string, date: string) =>
    Math.max(typedOf(categoryId, date), calendarOf(categoryId, date));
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
    } else {
      showSaved(categoryId);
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
    } else {
      showSaved(categoryId);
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
      const typedHours = typedOf(category.id, day.date);
      const calendarHours = calendarOf(category.id, day.date);
      const done = doneOf(category.id, day.date);
      used += done;
      // Plan still ahead (later days: all of it; today: what's left), and how much of it has
      // a time on the calendar
      const ahead = state === "future" ? plan : state === "today" ? Math.max(0, plan - done) : 0;
      const scheduled =
        state === "future" ? Math.min(ahead, calendarHours) : state === "today" ? Math.min(ahead, Math.max(0, calendarHours - done)) : 0;
      return {
        day,
        state,
        plan,
        typed: typedHours,
        calendar: calendarHours,
        done,
        used,
        ahead,
        scheduled,
        counts: counted(state, plan, done),
      };
    });
    // The week: done so far, and plan still ahead (the rest of today's plan, then later days)
    const done = cells.reduce((sum, cell) => sum + cell.done, 0);
    const ahead = cells.reduce((sum, cell) => sum + cell.ahead, 0);
    const scheduled = cells.reduce((sum, cell) => sum + cell.scheduled, 0);
    // Once the week is over, a goal's shortfall shows as missed
    const missed = weekOver && goal && goal.direction === "at_least" ? Math.max(0, goal.goal - done) : 0;
    const hasHours = cells.some((cell) => cell.plan > 0 || cell.done > 0);
    // The row's biggest day, so its day bars share one scale and their lengths compare
    const dayScale = Math.max(0, ...cells.map((cell) => Math.max(cell.plan, cell.done)));
    return { category, goal, direction, cells, done, ahead, scheduled, missed, hasHours, dayScale };
  });
  type Row = (typeof rows)[number];
  type Cell = Row["cells"][number];

  const groups = [
    { key: "goals", title: "Goals", rows: rows.filter((row) => row.goal?.direction === "at_least") },
    { key: "limits", title: "Limits", rows: rows.filter((row) => row.goal?.direction === "at_most") },
    { key: "none", title: "No goal", rows: rows.filter((row) => !row.goal) },
  ].filter((group) => group.rows.length > 0);

  // Sections start open; folding one is remembered in a cookie, so the server draws it the
  // same way next time
  const folds = useFolds(folded);
  const isOpen = (key: string) => !folds.isFolded(sectionFold(key));

  // Each day's hours across categories: done on past days, the bigger of plan and done today,
  // the plan on later days
  const dayTotals = days.map((_, index) => rows.reduce((sum, row) => sum + row.cells[index].counts, 0));

  const groupHeader = (group: (typeof groups)[number]) => {
    const open = isOpen(group.key);
    return (
      <button
        type="button"
        onClick={() => folds.toggle(sectionFold(group.key))}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800"
      >
        <span aria-hidden="true" className={`inline-block transition-transform ${open ? "rotate-90" : ""}`}>
          ›
        </span>
        {group.title} ({group.rows.length})
      </button>
    );
  };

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
            className="flex size-7 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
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

  // One day, the same shape on every day: the plan (a labelled box, typed into today and later
  // days), a bar of done against it, and what was done. A limit shows that day's hours and the
  // limit being used up instead.
  const dayCell = (row: Row, cell: Cell) => {
    const isLimit = row.goal?.direction === "at_most";
    if (cell.state === "past" && !weekTracked) {
      return <div className="text-xs text-stone-400">not tracked</div>;
    }
    if (isLimit && row.goal) {
      // A day with nothing: a dash and an empty bar, no running total
      const quiet = cell.state === "future" || cell.done === 0;
      const shown = quiet ? 0 : cell.used;
      const limit = row.goal.goal;
      return (
        <div className="flex flex-col items-center gap-1.5">
          <div
            className={`flex h-11 w-[3.75rem] items-center justify-center text-sm tabular-nums ${
              cell.done > 0 ? "text-stone-900" : "text-stone-400"
            }`}
          >
            {cell.state === "future" ? "" : cell.done > 0 ? formatHours(cell.done) : "-"}
          </div>
          <GoalMeter
            className="w-[3.75rem]"
            height={6}
            headroom
            color={row.category.color}
            done={shown}
            target={quiet ? null : limit}
            isLimit
            scaleTo={row.done}
            label={quiet ? undefined : `${formatHours(shown)} used of a ${formatHours(limit)} limit this week`}
          />
          <div className="h-4 whitespace-nowrap text-xs tabular-nums text-stone-500">
            {quiet ? "" : shown > limit ? `${formatHours(shown - limit)} over` : `${formatHours(shown)} of ${formatHours(limit)}`}
          </div>
        </div>
      );
    }
    const box = "flex h-11 w-[3.75rem] flex-col items-center justify-center gap-0.5 rounded-lg border";
    return (
      <div className="flex flex-col items-center gap-1.5">
        {cell.state === "past" ? (
          <div className={`${box} border-transparent bg-stone-100`}>
            <span className="text-[10px] leading-none text-stone-500">plan</span>
            <span className={`text-sm font-medium tabular-nums ${cell.plan ? "text-stone-900" : "text-stone-400"}`}>
              {cell.plan ? formatHours(cell.plan) : "-"}
            </span>
          </div>
        ) : (
          <label
            className={`${box} cursor-text border-stone-200 bg-white focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30`}
          >
            <span className="text-[10px] leading-none text-stone-500">plan</span>
            <HoursInput
              key={`${row.category.id}:${cell.day.date}:${cell.typed}:${cell.plan}`}
              value={cell.typed || null}
              shown={cell.plan || null}
              hint={cell.calendar > 0 ? `${plain(cell.calendar)}h` : undefined}
              onSave={(hours) => savePlan(row.category.id, cell.day.date, hours)}
              label={`${row.category.name} plan for ${cell.day.weekday} ${cell.day.dayNumber}, in hours`}
              unit
              bare
              className="w-12 font-medium"
            />
          </label>
        )}
        <GoalMeter
          className="w-[3.75rem]"
          height={6}
          color={row.category.color}
          done={cell.done}
          ahead={cell.ahead}
          scheduled={cell.scheduled}
          target={cell.plan || null}
          isLimit={isLimit}
          missed={cell.state === "past" ? Math.max(0, cell.plan - cell.done) : 0}
          scaleTo={row.dayScale}
          label={
            cell.state === "future"
              ? undefined
              : cell.plan > 0
                ? `${formatHours(cell.done)} done of ${formatHours(cell.plan)} planned`
                : `${formatHours(cell.done)} done`
          }
        />
        <div className="h-4 whitespace-nowrap text-xs tabular-nums text-stone-500">
          {cell.state === "future" || (cell.done === 0 && cell.plan === 0) ? "" : `${formatHours(cell.done)} done`}
        </div>
      </div>
    );
  };

  // The week as one bar against the goal, then its numbers in a row, each with a tiny label
  // and swatch under it so it names itself: done, plan, goal (a limit: done, over, limit)
  const weekCell = (row: Row) => {
    if (!weekTracked) {
      return <span className="text-xs text-stone-500">Not tracked</span>;
    }
    const color = row.category.color;
    const target = row.goal?.goal ?? null;
    const isLimit = row.goal?.direction === "at_most";
    const hasPlan = row.ahead > 0.005;
    const past = target === null ? 0 : row.done - target;
    const tick = <span className="mx-0.5 h-2.5 w-0.5 rounded-full bg-stone-900" />;
    const box = (background: string) => <span className="size-2 rounded-sm" style={{ background }} />;
    type WeekNumber = { key: string; hours: number; label: string; swatch: ReactNode; strong?: boolean };
    const numbers: WeekNumber[] = isLimit
      ? [
          { key: "done", hours: row.done, label: "done", swatch: box(color), strong: true },
          ...(past > 0.005 ? [{ key: "over", hours: past, label: "over", swatch: box(stripeOf(color)) }] : []),
          { key: "limit", hours: target!, label: "limit", swatch: tick },
        ]
      : [
          { key: "done", hours: row.done, label: "done", swatch: box(color), strong: true },
          ...(hasPlan ? [{ key: "plan", hours: row.ahead, label: "plan", swatch: box("#d6d3d1") }] : []),
          ...(target !== null ? [{ key: "goal", hours: target, label: "goal", swatch: tick }] : []),
        ];
    return (
      <div>
        <GoalMeter
          height={10}
          headroom
          color={color}
          done={row.done}
          ahead={row.ahead}
          scheduled={row.scheduled}
          missed={row.missed}
          target={target}
          isLimit={isLimit}
          label={`${formatHours(row.done)} done${hasPlan ? `, ${formatHours(row.ahead)} planned` : ""}${
            target === null ? "" : ` of ${formatHours(target)} ${isLimit ? "limit" : "goal"}`
          }`}
        />
        <dl className={`mt-2.5 ${WEEK_NUMBERS}`}>
          {numbers.map((number) => (
            <div key={number.key} className="flex flex-col">
              {/* The label comes first for screen readers; it shows under the number */}
              <dt className="order-2 mt-0.5 flex items-center gap-1 text-[11px] text-stone-500">
                {number.swatch}
                {number.label}
              </dt>
              <dd className={`order-1 text-sm ${number.strong ? "font-semibold text-stone-900" : "text-stone-700"}`}>
                {formatHours(number.hours)}
              </dd>
            </div>
          ))}
        </dl>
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
        return { cell, done: 0, over: 0, missed: 0, planned: 0 };
      }
      if (isLimit && row.goal) {
        // A limit: the part of each day past the week's limit, striped
        const before = used;
        used += cell.done;
        const over = Math.max(0, used - Math.max(row.goal.goal, before));
        return { cell, done: cell.done - over, over, missed: 0, planned: 0 };
      }
      return {
        cell,
        done: cell.state === "future" ? 0 : cell.done,
        over: 0,
        missed: cell.state === "past" ? Math.max(0, cell.plan - cell.done) : 0,
        planned:
          cell.state === "future" ? cell.plan : cell.state === "today" ? Math.max(0, cell.plan - cell.done) : 0,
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
              ? `${formatHours(picked.done)} done so far`
              : "";

    // The folded line: done against the goal or limit, and the week as one thin bar
    const weekOverBy = isLimit && row.goal ? Math.max(0, row.done - row.goal.goal) : 0;
    const numbers = row.goal ? (
      <>
        <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> /{" "}
        {formatHours(row.goal.goal)} {isLimit ? "limit" : "goal"}
        {isLimit && weekOverBy > 0.005 && <> · {formatHours(weekOverBy)} over</>}
        {!isLimit && row.done >= row.goal.goal - 0.005 && <span className="text-accent"> ✓</span>}
      </>
    ) : (
      <>
        <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done
      </>
    );

    return (
      <FoldCard
        foldKey={cardFold(row.category.id)}
        folded={folded.includes(cardFold(row.category.id))}
        title={
          <>
            {swatch(row.category)}
            <span className="truncate">{row.category.name}</span>
            {savedMark(row.category.id)}
          </>
        }
        numbers={numbers}
        bar={
          row.goal && weekTracked ? (
            <GoalMeter
              color={color}
              done={row.done}
              ahead={row.ahead}
              scheduled={row.scheduled}
              missed={row.missed}
              target={row.goal.goal}
              isLimit={isLimit}
              height={6}
            />
          ) : undefined
        }
      >
        <div className="space-y-3.5">

          {/* The week's goal, at the top and labelled so it reads as the goal */}
          <div className="rounded-xl bg-stone-50 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Weekly goal</span>
              {goalControls(row, true)}
            </div>
            <p className="mt-1 text-xs text-stone-500">{lastWeekText(row.category.id)}</p>
          </div>

          {/* The key, above the chart: what its parts add up to for the week */}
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

          {/* The daily chart: done solid, a past day's missed part outlined, planned gray, over a
              limit striped */}
          <div
            className="grid grid-cols-7 items-end gap-1.5 border-b border-stone-200 pb-0.5"
            style={{ height: CHART }}
            aria-hidden="true"
          >
            {bars.map((bar) => (
              <div key={bar.cell.day.date} className="relative flex h-full flex-col justify-end">
                {bar.missed > 0 && (
                  <div className="rounded-t" style={{ height: px(bar.missed), ...missedStyle(color) }} />
                )}
                {bar.over > 0 && <div className="rounded-t" style={{ height: px(bar.over), background: stripeOf(color) }} />}
                {bar.done > 0 && (
                  <div
                    className={bar.missed > 0 || bar.over > 0 ? "" : "rounded-t"}
                    style={{ height: px(bar.done), backgroundColor: color }}
                  />
                )}
                {bar.planned > 0 && <div className="rounded-t bg-stone-300" style={{ height: px(bar.planned) }} />}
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
              {pickedNote && <div className="text-xs text-stone-500">{pickedNote}</div>}
            </div>
            {editable && (
              <div className="flex shrink-0 items-center gap-1.5">
                {/* The label sits with the number it names */}
                <span className="mr-1 text-xs text-stone-500">Plan</span>
                <button
                  type="button"
                  onClick={() => stepPlan(row, picked.day.date, -0.25)}
                  aria-label="Plan 15 minutes less"
                  className="flex size-9 items-center justify-center rounded-full border border-stone-200 bg-white text-lg text-stone-600"
                >
                  −
                </button>
                <HoursInput
                  key={`${row.category.id}:${picked.day.date}:${picked.typed}:${picked.plan}`}
                  value={picked.typed || null}
                  shown={picked.plan || null}
                  hint={picked.calendar > 0 ? `${plain(picked.calendar)}h` : undefined}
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
        </div>
      </FoldCard>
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
        <table className="w-full min-w-[76rem] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-40" />
            <col className="w-52" />
            {days.map((day) => (
              <col key={day.date} />
            ))}
            <col className="w-72" />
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
              <th className="sticky top-0 z-10 bg-white px-4 py-3 font-medium shadow-[inset_0_-1px_0_var(--color-stone-200)]">
                Week
              </th>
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
                    <tr key={row.category.id} className="group border-b border-stone-100">
                      <td className="px-4 py-3 font-medium">
                        <span className="flex items-center gap-2">
                          {swatch(row.category)}
                          <span className="truncate">{row.category.name}</span>
                          <span className="ml-auto">{savedMark(row.category.id)}</span>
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
                          <div className="flex justify-center">{dayCell(row, cell)}</div>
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
