"use client";

import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import { directionOf, directionOfKind, kindOf, type GoalDirection } from "@/lib/goals";
import { cardFold, sectionFold } from "@/lib/folds";
import GoalMeter, { calendarStyle, missedStyle, stripeOf } from "@/components/goal-meter";
import HourLines, { linesFor } from "@/components/hour-lines";
import { formatHours } from "@/lib/hours";
import { saveDayPlan, saveGoal } from "./actions";
import HoursInput from "@/components/hours-input";
import FoldCard from "./fold-card";
import { useFolds } from "./use-folds";

export type WeekTableGoal = { goal: number; direction: GoalDirection };

// kind: what it's for (goal, limit or track), set on the Categories page
type Category = { id: string; name: string; color: string; kind: string };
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
  // Calendar time not done yet, per category per day: planned (still ahead) and Plan blocks
  // to confirm. Measured against the day goals (typed), never merged with them.
  planned: Record<string, number>;
  toConfirm: Record<string, number>;
  // Sections and cards folded before (remembered in a cookie), e.g. "s:none", "c:<id>"
  folded: string[];
};

const keyOf = (categoryId: string, date: string) => `${categoryId}:${date}`;

// The Week column's numbers sit on one grid of four, so rows line up. Each keeps at least 3rem
// and never wraps; a narrow window scrolls the table instead.
const WEEK_NUMBERS = "grid grid-cols-[repeat(4,minmax(3rem,1fr))] gap-2 whitespace-nowrap tabular-nums";

type DayState = "past" | "today" | "future";

// What a day adds up to: its calendar time (done, to confirm, and planned)
function counted(done: number, waiting: number, planned: number) {
  return done + waiting + planned;
}

// Plan → Week: one row per category, in three groups by what each category is for: Goals,
// Limits and Tracking only. Each section folds, and on phones each category's card folds too. Each row has the goal, then every day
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
  planned,
  toConfirm,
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
  // The day goal (what was typed), and the calendar time measured against it
  const goalOf = (categoryId: string, date: string) => plans[keyOf(categoryId, date)] ?? 0;
  const plannedOf = (categoryId: string, date: string) => planned[keyOf(categoryId, date)] ?? 0;
  const waitingOf = (categoryId: string, date: string) => toConfirm[keyOf(categoryId, date)] ?? 0;
  const doneOf = (categoryId: string, date: string) => actual[keyOf(categoryId, date)] ?? 0;
  // Which way a category's goals point comes from what it's for
  const kindFor = (category: Category) => kindOf(category.kind);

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
    // direction: the category's (from its kind); the server works it out the same way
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
    const result = await saveGoal(weekStart, categoryId, hours);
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

  // Everything each row needs, worked out once for both layouts
  const rows = categories.map((category) => {
    const goal = goals[category.id];
    const kind = kindFor(category);
    const direction = directionOfKind(kind);
    // used: the running total by the end of each day, for a limit's bars
    let used = 0;
    const cells = days.map((day) => {
      const state = stateOf(day.date);
      // The day goal, then the day's calendar time: done, to confirm, and planned
      const dayGoal = goalOf(category.id, day.date);
      const done = doneOf(category.id, day.date);
      const waiting = waitingOf(category.id, day.date);
      const ahead = plannedOf(category.id, day.date);
      used += done;
      return {
        day,
        state,
        plan: dayGoal,
        typed: dayGoal,
        done,
        used,
        waiting,
        ahead,
        counts: counted(done, waiting, ahead),
      };
    });
    // The week: done so far, to confirm, planned, and the day goals added up
    const done = cells.reduce((sum, cell) => sum + cell.done, 0);
    const waiting = cells.reduce((sum, cell) => sum + cell.waiting, 0);
    const ahead = cells.reduce((sum, cell) => sum + cell.ahead, 0);
    const dayGoals = cells.reduce((sum, cell) => sum + cell.plan, 0);
    // Once the week is over, a goal's shortfall shows as missed
    const missed = weekOver && goal && goal.direction === "at_least" ? Math.max(0, goal.goal - done) : 0;
    const hasHours = cells.some((cell) => cell.plan > 0 || cell.counts > 0);
    // The row's biggest day, so its day bars share one scale and their lengths compare
    const dayScale = Math.max(0, ...cells.map((cell) => Math.max(cell.plan, cell.counts)));
    return { category, kind, goal, direction, cells, done, waiting, ahead, dayGoals, missed, hasHours, dayScale };
  });
  type Row = (typeof rows)[number];

  // Tracking only: categories with hours this week (done, typed or on the calendar) first, then the
  // rest, each in the usual order. Read from what the server sent, not what's being typed, so
  // a row doesn't jump away while you edit it; it moves after the save comes back.
  const withHours = new Set(
    Object.entries({ ...actual, ...typed, ...planned, ...toConfirm })
      .filter(
        ([key]) =>
          (actual[key] ?? 0) > 0 || (typed[key] ?? 0) > 0 || (planned[key] ?? 0) > 0 || (toConfirm[key] ?? 0) > 0
      )
      .map(([key]) => key.split(":")[0])
  );
  const noGoalOrder = (list: Row[]) => [
    ...list.filter((row) => withHours.has(row.category.id)),
    ...list.filter((row) => !withHours.has(row.category.id)),
  ];
  type Cell = Row["cells"][number];

  const groups = [
    { key: "goals", title: "Goals", rows: rows.filter((row) => row.kind === "goal") },
    { key: "limits", title: "Limits", rows: rows.filter((row) => row.kind === "limit") },
    { key: "none", title: "Tracking only", rows: noGoalOrder(rows.filter((row) => row.kind === "track")) },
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

  // The week's hours for a Goal or Limit (which one comes from the category, set on the
  // Categories page). Track only rows have none.
  const goalControls = (row: Row, compact: boolean) => (
    <div className="flex items-center gap-1.5">
      <HoursInput
        key={`${row.category.id}:${row.goal?.goal ?? ""}`}
        value={row.goal?.goal ?? null}
        onSave={(hours) => saveGoalFor(row.category.id, hours, row.direction)}
        label={`${row.category.name} ${row.direction === "at_most" ? "limit" : "goal"} for the week, in hours`}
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
  // Under a day's bar: what's on its calendar, in one short line
  const dayCellText = (cell: Cell) =>
    cell.waiting > 0.005
      ? `${formatHours(cell.waiting)} to confirm`
      : cell.done > 0.005
        ? `${formatHours(cell.done)} done`
        : cell.ahead > 0.005
          ? `${formatHours(cell.ahead)} planned`
          : cell.state !== "future" && cell.plan > 0
            ? "0h done"
            : "";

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
    // Track only: a plain number for the day, no "goal" label or box until hovered, so an empty
    // day reads as nothing rather than something to fill in. Past days show what was set.
    const trackOnly = row.kind === "track";
    return (
      <div className="flex flex-col items-center gap-1.5">
        {trackOnly ? (
          <div className={`${box} border-transparent`}>
            {cell.state === "past" ? (
              <span className={`text-sm tabular-nums ${cell.plan ? "text-stone-700" : "text-stone-300"}`}>
                {cell.plan ? formatHours(cell.plan) : "–"}
              </span>
            ) : (
              <HoursInput
                key={`${row.category.id}:${cell.day.date}:${cell.typed}`}
                value={cell.typed || null}
                onSave={(hours) => savePlan(row.category.id, cell.day.date, hours)}
                label={`${row.category.name} hours for ${cell.day.weekday} ${cell.day.dayNumber}`}
                placeholder="–"
                unit
                quiet
                className="w-14"
              />
            )}
          </div>
        ) : cell.state === "past" ? (
          <div className={`${box} border-transparent bg-stone-100`}>
            <span className="text-[10px] leading-none text-stone-500">goal</span>
            <span className={`text-sm font-medium tabular-nums ${cell.plan ? "text-stone-900" : "text-stone-400"}`}>
              {cell.plan ? formatHours(cell.plan) : "-"}
            </span>
          </div>
        ) : (
          <label
            className={`${box} cursor-text border-stone-200 bg-white focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30`}
          >
            <span className="text-[10px] leading-none text-stone-500">goal</span>
            <HoursInput
              key={`${row.category.id}:${cell.day.date}:${cell.typed}`}
              value={cell.typed || null}
              onSave={(hours) => savePlan(row.category.id, cell.day.date, hours)}
              label={`${row.category.name} day goal for ${cell.day.weekday} ${cell.day.dayNumber}, in hours`}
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
          toConfirm={cell.waiting}
          ahead={cell.ahead}
          scheduled={cell.ahead}
          target={cell.plan || null}
          isLimit={isLimit}
          missed={cell.state === "past" ? Math.max(0, cell.plan - cell.done - cell.waiting) : 0}
          scaleTo={row.dayScale}
          label={dayCellText(cell) || undefined}
        />
        <div className="h-4 whitespace-nowrap text-xs tabular-nums text-stone-500">{dayCellText(cell)}</div>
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
    const hasPlan = row.ahead + row.waiting > 0.005;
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
          ...(row.waiting > 0.005
            ? [{ key: "confirm", hours: row.waiting, label: "to confirm", swatch: <span className="size-2 rounded-sm border border-dashed" style={{ borderColor: color }} /> }]
            : []),
          ...(row.ahead > 0.005
            ? [{ key: "planned", hours: row.ahead, label: "planned", swatch: <span className="size-2 rounded-sm" style={calendarStyle(color)} /> }]
            : []),
          ...(hasPlan ? [{ key: "total", hours: row.done + row.waiting + row.ahead, label: "done + planned", swatch: null, strong: true }] : []),
        ];
    return (
      <div>
        {/* Above the bar: the day goals added up, then the week goal (the tick), in the same
            order as the day cells and the week column */}
        {!isLimit && (target !== null || row.dayGoals > 0) && (
          <p className="mb-1.5 flex flex-wrap gap-x-3 text-[11px] tabular-nums text-stone-500">
            {row.dayGoals > 0 && (
              <span>
                daily goals total <span className="font-medium text-stone-800">{formatHours(row.dayGoals)}</span>
              </span>
            )}
            {target !== null && (
              <span className="flex items-center gap-1">
                {tick}week goal <span className="font-medium text-stone-800">{formatHours(target)}</span>
              </span>
            )}
          </p>
        )}
        <GoalMeter
          height={10}
          headroom
          color={color}
          done={row.done}
          toConfirm={isLimit ? 0 : row.waiting}
          ahead={isLimit ? 0 : row.ahead}
          scheduled={isLimit ? 0 : row.ahead}
          missed={row.missed}
          target={target}
          isLimit={isLimit}
          label={`${formatHours(row.done)} done${hasPlan ? `, ${formatHours(row.waiting + row.ahead)} more on your calendar` : ""}${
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
    const current = goalOf(row.category.id, date);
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
    const top = Math.max(0.25, ...row.cells.map((cell) => Math.max(cell.plan, cell.counts)));
    const px = (hours: number) => `${(hours / top) * (CHART - 6)}px`;
    let used = 0;
    const bars = row.cells.map((cell) => {
      const untracked = cell.state === "past" && !weekTracked;
      if (untracked) {
        return { cell, done: 0, over: 0, missed: 0, waiting: 0, planned: 0 };
      }
      if (isLimit && row.goal) {
        // A limit: the part of each day past the week's limit, striped
        const before = used;
        used += cell.done;
        const over = Math.max(0, used - Math.max(row.goal.goal, before));
        return { cell, done: cell.done - over, over, missed: 0, waiting: 0, planned: 0 };
      }
      // Calendar time: done, to confirm (dashed), planned (outlined); a past day's day goal
      // not reached shows as missed
      return {
        cell,
        done: cell.done,
        over: 0,
        missed: cell.state === "past" ? Math.max(0, cell.plan - cell.done - cell.waiting) : 0,
        waiting: cell.waiting,
        planned: cell.ahead,
      };
    });
    const editable = !isLimit && picked.state !== "past";
    const pickedLabel = `${picked.day.weekday} ${picked.day.dayNumber}`;
    const pickedNote =
      picked.state === "past" && !weekTracked
        ? "Not tracked"
        : isLimit
          ? `${formatHours(picked.done)} done`
          : [
              `${formatHours(picked.done)} done`,
              picked.waiting > 0.005 ? `${formatHours(picked.waiting)} to confirm` : null,
              picked.ahead > 0.005 ? `${formatHours(picked.ahead)} planned` : null,
            ]
              .filter(Boolean)
              .join(" · ");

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
              toConfirm={isLimit ? 0 : row.waiting}
              ahead={isLimit ? 0 : row.ahead}
              scheduled={isLimit ? 0 : row.ahead}
              missed={row.missed}
              target={row.goal.goal}
              isLimit={isLimit}
              height={6}
            />
          ) : undefined
        }
      >
        <div className="space-y-3.5">

          {/* The week's goal or limit, at the top and labelled (Track only has none) */}
          {row.kind !== "track" && (
            <div className="rounded-xl bg-stone-50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{row.kind === "limit" ? "Week limit" : "Week goal"}</span>
                {goalControls(row, true)}
              </div>
              <p className="mt-1 text-xs text-stone-500">{lastWeekText(row.category.id)}</p>
            </div>
          )}

          {/* The key, above the chart: what its parts add up to for the week */}
          {weekTracked ? (
            <div>
              {/* Above the key: the day goals added up, then the week goal (the tick), in the same
                  order as on wide screens */}
              {!isLimit && (row.goal || row.dayGoals > 0) && (
                <p className="mb-2 flex flex-wrap gap-x-4 text-xs tabular-nums text-stone-500">
                  {row.dayGoals > 0 && (
                    <span>
                      Daily goals total <span className="font-medium text-stone-800">{formatHours(row.dayGoals)}</span>
                    </span>
                  )}
                  {row.goal && (
                    <span>
                      Week goal <span className="font-medium text-stone-800">{formatHours(row.goal.goal)}</span>
                    </span>
                  )}
                </p>
              )}
              <HourLines
                columns={2}
                color={color}
                lines={linesFor({
                  done: row.done,
                  toConfirm: row.waiting,
                  planned: row.ahead,
                  missed: row.missed,
                  target: row.goal?.goal ?? null,
                  isLimit,
                  // The week goal is shown above, with the daily goals total
                  showGoal: false,
                })}
              />
            </div>
          ) : (
            <p className="text-xs text-stone-500">Not tracked</p>
          )}

          {/* The daily chart: calendar time per day (done solid, to confirm dashed, planned
              outlined), a past day's goal not reached outlined, over a limit striped */}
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
                {bar.waiting > 0 && (
                  <div style={{ height: px(bar.waiting), border: `1.5px dashed ${color}`, boxSizing: "border-box" }} />
                )}
                {bar.planned > 0 && <div className="rounded-t" style={{ height: px(bar.planned), ...calendarStyle(color) }} />}
              </div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {row.cells.map((cell) => {
              const isPicked = cell.day.date === picked.day.date;
              return (
                <button
                  key={cell.day.date}
                  type="button"
                  onClick={() => setPickedDays((current) => ({ ...current, [row.category.id]: cell.day.date }))}
                  aria-pressed={isPicked}
                  aria-label={`${cell.day.weekday} ${cell.day.dayNumber}`}
                  // A light border and hover so each day reads as a button
                  className={`flex flex-col items-center rounded-lg border py-1.5 transition-colors ${
                    isPicked ? "border-sky-200 bg-sky-50" : "border-stone-200 bg-white hover:bg-stone-50 active:bg-stone-100"
                  } ${cell.state === "today" ? "text-sky-800" : "text-stone-500"}`}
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
            {/* Track only: a plain hours field for the day, no stepper */}
            {editable && row.kind === "track" && (
              <HoursInput
                key={`${row.category.id}:${picked.day.date}:${picked.typed}`}
                value={picked.typed || null}
                onSave={(hours) => savePlan(row.category.id, picked.day.date, hours)}
                label={`${row.category.name} hours for ${picked.day.weekday} ${picked.day.dayNumber}`}
                placeholder="– h"
                unit
                quiet
                className="w-16"
              />
            )}
            {editable && row.kind !== "track" && (
              <div className="flex shrink-0 items-center gap-1.5">
                {/* The label sits with the number it names */}
                <span className="mr-1 text-xs text-stone-500">Goal</span>
                <button
                  type="button"
                  onClick={() => stepPlan(row, picked.day.date, -0.25)}
                  aria-label="Day goal 15 minutes less"
                  className="flex size-9 items-center justify-center rounded-full border border-stone-200 bg-white text-lg text-stone-600"
                >
                  −
                </button>
                <HoursInput
                  key={`${row.category.id}:${picked.day.date}:${picked.typed}`}
                  value={picked.typed || null}
                  onSave={(hours) => savePlan(row.category.id, picked.day.date, hours)}
                  label={`${row.category.name} on ${pickedLabel}, in hours`}
                  placeholder="0"
                  className="w-14"
                />
                <button
                  type="button"
                  onClick={() => stepPlan(row, picked.day.date, 0.25)}
                  aria-label="Day goal 15 minutes more"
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
        {/* Fixed column widths, so changing a goal never moves anything */}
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
                        {row.kind !== "track" && goalControls(row, false)}
                        <div className={`text-xs text-stone-500 ${row.kind !== "track" ? "mt-1" : ""}`}>
                          {lastWeekText(row.category.id)}
                        </div>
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
