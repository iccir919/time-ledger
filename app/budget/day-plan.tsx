"use client";

import Link from "next/link";
import { useState } from "react";
import type { CategoryGroup } from "@/components/category-select";
import type { GoalDirection } from "@/lib/goals";
import GoalMeter from "@/components/goal-meter";
import HoursInput, { plain } from "@/components/hours-input";
import { formatHours } from "@/lib/hours";
import { saveDayPlan } from "./actions";
import PlanBlockDialog, { type BlockDraft } from "./plan-block-dialog";

export type DayPlanRow = {
  id: string;
  name: string;
  color: string;
  // The day's plan: the larger of the hours typed and the Plan calendar's time
  plan: number;
  // The hours typed for the day, and all of the day's Plan calendar time
  typed: number;
  calendar: number;
  // Hours done so far this day
  done: number;
  // Plan calendar hours still ahead this day (none on a past day), shown inside the bar
  scheduled: number;
  // The week's goal direction
  direction: GoalDirection;
  // For a limit: how far the week is past it, by the end of this day
  over: number;
  // For a goal: the week's goal and how much of it is still to do; null without one
  weekGoal: number | null;
  weekLeft: number | null;
};

type OtherCategory = { id: string; name: string; color: string };

type DayPlanProps = {
  date: string;
  state: "past" | "today" | "future";
  rows: DayPlanRow[];
  // Categories without a goal or limit that aren't listed yet, for "Plan another category"
  others: OtherCategory[];
  // Link to the day's week
  weekHref: string;
  // For the add-time popup
  days: { date: string; label: string }[];
  groups: CategoryGroup[];
  timeZone: string;
  canPlan: boolean;
  canLog: boolean;
  // Minutes since midnight now, when this day is today
  nowMinutes: number | null;
};

// Below this, two hour counts are the same (floating point leftovers)
const EPSILON = 0.005;

// "HH:MM" from minutes after midnight
function toTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// The popup's starting point for adding time: the plan hours without a time (rounded up to 15 minutes),
// at the next full hour today or 9 AM on a later day, kept inside the day
function draftFor(categoryId: string, hours: number, date: string, nowMinutes: number | null): BlockDraft {
  const length = Math.max(15, Math.ceil((hours * 60) / 15) * 15);
  const wanted = nowMinutes !== null ? Math.ceil(nowMinutes / 60) * 60 : 9 * 60;
  const start = Math.max(0, Math.min(wanted, 24 * 60 - length));
  const end = Math.min(start + length, 24 * 60 - 1);
  return { kind: "plan", categoryId, date, start: toTime(start), end: toTime(end) };
}

const stepButton =
  "flex size-8 items-center justify-center rounded-full border border-stone-200 bg-white text-lg text-stone-600 hover:bg-stone-50";

// Plan → Day, beside the timeline: each category for the day, as one bar against the day's plan
// (the same bar as Week: solid done, outlined for plan still ahead on the calendar, gray for plan
// ahead with no time yet, hollow for missed on a past day, past the tick solid for a goal and
// striped for a limit). Today and later, each goal's plan can be set right here with − and +,
// like the phone Week card; limits stay read-only. Under each bar, a button to put the rest on
// the calendar.
export default function DayPlan({
  date,
  state,
  rows,
  others,
  weekHref,
  days,
  groups,
  timeZone,
  canPlan,
  canLog,
  nowMinutes,
}: DayPlanProps) {
  const [draft, setDraft] = useState<BlockDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Typed hours, saved right away on screen, then on the server; put back if the save fails.
  // When the server sends new rows (after any save), take them in.
  const typedFrom = (list: DayPlanRow[]) => Object.fromEntries(list.map((row) => [row.id, row.typed]));
  const [typed, setTyped] = useState<Record<string, number>>(() => typedFrom(rows));
  const [fromServer, setFromServer] = useState(rows);
  if (fromServer !== rows) {
    setFromServer(rows);
    setTyped(typedFrom(rows));
  }

  // Categories without a goal added with "Plan another category", until they have a plan
  const [added, setAdded] = useState<OtherCategory[]>([]);
  const [picking, setPicking] = useState(false);
  const addedRows: DayPlanRow[] = added
    .filter((category) => !rows.some((row) => row.id === category.id))
    .map((category) => ({
      ...category,
      plan: 0,
      typed: 0,
      calendar: 0,
      done: 0,
      scheduled: 0,
      direction: "at_least",
      over: 0,
      weekGoal: null,
      weekLeft: null,
    }));
  const allRows = [...rows, ...addedRows];
  const stillOther = others.filter((category) => !allRows.some((row) => row.id === category.id));

  const editable = state !== "past";
  const typedOf = (row: DayPlanRow) => typed[row.id] ?? row.typed;
  // A day's plan: the larger of what's typed and what's on the calendar
  const planOf = (row: DayPlanRow) => Math.max(typedOf(row), row.calendar);

  async function savePlan(row: DayPlanRow, hours: number | null) {
    const before = typedOf(row);
    setError(null);
    setTyped((current) => ({ ...current, [row.id]: hours ?? 0 }));
    const result = await saveDayPlan(date, row.id, hours);
    if (result.error) {
      setTyped((current) => ({ ...current, [row.id]: before }));
      setError(result.error);
    }
  }

  // − and + move the plan by 15 minutes
  function stepPlan(row: DayPlanRow, change: number) {
    const next = Math.max(0, Math.round((planOf(row) + change) * 4) / 4);
    savePlan(row, next === 0 ? null : next);
  }

  // Goals and limits read differently ("done" vs "used"), so with both, each gets a heading
  const goalRows = allRows.filter((row) => row.direction !== "at_most");
  const limitRows = allRows.filter((row) => row.direction === "at_most");
  const sections =
    goalRows.length > 0 && limitRows.length > 0
      ? [
          { title: "Goals", rows: goalRows },
          { title: "Limits", rows: limitRows },
        ]
      : [{ title: null, rows: allRows }];

  const nameOf = (row: DayPlanRow) => (
    <span className="flex min-w-0 items-center gap-2 font-medium">
      <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
      <span className="truncate">{row.name}</span>
    </span>
  );

  // A limit, or any row on a past day: read-only, as before
  const readOnlyRow = (row: DayPlanRow) => {
    const isLimit = row.direction === "at_most";
    const plan = planOf(row);
    // Done time without a plan this day (often a limit): just its hours, and how far over
    // the week's limit is
    if (plan === 0) {
      return (
        <li key={row.id} className="flex items-baseline justify-between gap-3">
          {nameOf(row)}
          <span className="shrink-0 text-sm tabular-nums text-stone-500">
            <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done
            {row.over > EPSILON && <> · {formatHours(row.over)} over</>}
          </span>
        </li>
      );
    }
    const past = row.done - plan;
    return (
      <li key={row.id}>
        <div className="flex items-baseline justify-between gap-3">
          {nameOf(row)}
          <span className="shrink-0 text-sm tabular-nums text-stone-500">
            <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done ·{" "}
            {formatHours(plan)} plan
            {isLimit && past > EPSILON && <> · {formatHours(past)} over</>}
          </span>
        </div>
        <GoalMeter
          className="mt-2.5"
          color={row.color}
          done={row.done}
          ahead={state === "past" ? 0 : Math.max(0, plan - row.done)}
          scheduled={state === "past" ? 0 : Math.min(row.scheduled, Math.max(0, plan - row.done))}
          missed={state === "past" ? Math.max(0, plan - row.done) : 0}
          target={plan}
          isLimit={isLimit}
        />
      </li>
    );
  };

  // A goal (or a category without one) today or later: the plan to change with − and +, the
  // bar, then what's done, what the week still needs, and a way to give the rest a time
  const editableRow = (row: DayPlanRow) => {
    const plan = planOf(row);
    const ahead = Math.max(0, plan - row.done);
    const onCalendar = Math.min(row.scheduled, ahead);
    const unscheduled = Math.max(0, ahead - onCalendar);
    const weekText =
      row.weekGoal !== null && row.weekLeft !== null
        ? `week goal ${formatHours(row.weekGoal)}, ${
            row.weekLeft > EPSILON ? `${formatHours(row.weekLeft)} left` : "met"
          }`
        : null;
    const doneText = plan === 0 && row.done <= EPSILON ? "Nothing planned" : `${formatHours(row.done)} done`;

    return (
      <li key={row.id}>
        <div className="flex items-center justify-between gap-3">
          {nameOf(row)}
          <span className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepPlan(row, -0.25)}
              disabled={plan === 0}
              aria-label={`${row.name}: plan 15 minutes less`}
              className={`${stepButton} disabled:opacity-40`}
            >
              −
            </button>
            <HoursInput
              key={`${row.id}:${typedOf(row)}:${plan}`}
              value={typedOf(row) || null}
              shown={plan || null}
              hint={row.calendar > 0 ? `${plain(row.calendar)}h` : undefined}
              onSave={(hours) => savePlan(row, hours)}
              label={`${row.name} plan for the day, in hours`}
              placeholder="0"
              unit
              className="w-14"
            />
            <button
              type="button"
              onClick={() => stepPlan(row, 0.25)}
              aria-label={`${row.name}: plan 15 minutes more`}
              className={stepButton}
            >
              +
            </button>
          </span>
        </div>

        {(plan > 0 || row.done > EPSILON) && (
          <GoalMeter
            className="mt-2.5"
            color={row.color}
            done={row.done}
            ahead={ahead}
            scheduled={onCalendar}
            target={plan > 0 ? plan : null}
          />
        )}

        <div className="mt-1.5 flex min-h-7 items-center justify-between gap-3 text-xs text-stone-500">
          <span className="tabular-nums">
            {doneText}
            {weekText && <> · {weekText}</>}
          </span>
          {unscheduled > EPSILON && canPlan && (
            <button
              type="button"
              onClick={() => setDraft(draftFor(row.id, unscheduled, date, nowMinutes))}
              className="shrink-0 py-1 text-sm font-medium text-accent hover:underline"
            >
              Add {formatHours(unscheduled)} to calendar
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section
      aria-label={state === "today" ? "Today's plan" : "This day's plan"}
      className="rounded-xl border border-stone-200 bg-white p-5"
    >
      <h2 className="font-semibold">{state === "today" ? "Today's plan" : "Plan"}</h2>

      {error && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      {allRows.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">
          Nothing planned or done this day.{" "}
          {!editable && (
            <Link href={weekHref} className="font-medium text-accent hover:underline">
              Open the week
            </Link>
          )}
        </p>
      ) : (
        sections.map((section) => (
          <div key={section.title ?? "all"} className="mt-4">
            {section.title && <h3 className="mb-3 text-xs font-medium text-stone-500">{section.title}</h3>}
            <ul className="space-y-4">
              {section.rows.map((row) =>
                editable && row.direction !== "at_most" ? editableRow(row) : readOnlyRow(row)
              )}
            </ul>
          </div>
        ))
      )}

      {/* Plan a category that has no goal or limit (and isn't listed yet) */}
      {editable && stillOther.length > 0 && (
        <div className="mt-4 border-t border-stone-100 pt-3">
          {picking ? (
            <select
              autoFocus
              defaultValue=""
              aria-label="Category to plan"
              onChange={(event) => {
                const category = stillOther.find((candidate) => candidate.id === event.target.value);
                if (category) {
                  setAdded((current) => [...current, category]);
                }
                setPicking(false);
              }}
              onBlur={() => setPicking(false)}
              className="h-9 w-full rounded-md border border-stone-200 bg-white px-2 text-sm"
            >
              <option value="" disabled>
                Pick a category
              </option>
              {stillOther.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          ) : (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="text-sm font-medium text-accent hover:underline"
            >
              + Plan another category
            </button>
          )}
        </div>
      )}

      {draft && (
        <PlanBlockDialog
          draft={draft}
          days={days}
          groups={groups}
          timeZone={timeZone}
          canPlan={canPlan}
          canLog={canLog}
          onClose={() => setDraft(null)}
        />
      )}
    </section>
  );
}
