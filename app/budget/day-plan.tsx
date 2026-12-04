"use client";

import Link from "next/link";
import { useState } from "react";
import type { GoalDirection } from "@/lib/goals";
import GoalMeter from "@/components/goal-meter";
import HoursInput, { plain } from "@/components/hours-input";
import { formatHours } from "@/lib/hours";
import { saveDayPlan } from "./actions";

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
  // Hours of passed Plan blocks still to confirm (dashed in the bar)
  toConfirm: number;
  // The week's goal direction
  direction: GoalDirection;
  // For a limit: how far the week is past it, by the end of this day
  over: number;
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
};

// Below this, two hour counts are the same (floating point leftovers)
const EPSILON = 0.005;

const stepButton =
  "flex size-8 items-center justify-center rounded-full border border-stone-200 bg-white text-lg text-stone-600 hover:bg-stone-50";

// Plan → Day, beside the timeline: each category for the day, as one bar against the day's plan
// (the same bar as Week: solid done, outlined for plan still ahead on the calendar, gray for plan
// ahead with no time yet, hollow for missed on a past day, past the tick solid for a goal and
// striped for a limit). Today and later, each goal's plan can be set right here with − and +,
// like the phone Week card; limits stay read-only.
export default function DayPlan({
  date,
  state,
  rows,
  others,
  weekHref,
}: DayPlanProps) {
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
      toConfirm: 0,
      direction: "at_least",
      over: 0,
    }));
  const allRows = [...rows, ...addedRows];
  const stillOther = others.filter((category) => !allRows.some((row) => row.id === category.id));

  const editable = state !== "past";
  const typedOf = (row: DayPlanRow) => typed[row.id] ?? row.typed;
  // A day's plan: the larger of what's typed and what's on the calendar
  const planOf = (row: DayPlanRow) => Math.max(typedOf(row), row.calendar);

  // A row whose plan couldn't go lower: its Plan calendar time is the least the plan can be
  const [floorNote, setFloorNote] = useState<string | null>(null);

  async function savePlan(row: DayPlanRow, hours: number | null) {
    const before = typedOf(row);
    setError(null);
    // Typed less than the calendar has: it saves, but the plan stays at the calendar's hours
    setFloorNote((hours ?? 0) < row.calendar - EPSILON ? row.id : null);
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
    // Already at the calendar's hours: say why instead of saving a number that changes nothing
    if (change < 0 && next < row.calendar - EPSILON) {
      setFloorNote(row.id);
      return;
    }
    setFloorNote(null);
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
    // What's left of the plan: first any passed Plan blocks still to confirm (dashed), then the
    // rest (ahead today, missed on a past day)
    const left = Math.max(0, plan - row.done);
    const waiting = Math.min(row.toConfirm, left);
    const rest = left - waiting;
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
          toConfirm={waiting}
          ahead={state === "past" ? 0 : rest}
          scheduled={state === "past" ? 0 : Math.min(row.scheduled, rest)}
          missed={state === "past" ? rest : 0}
          target={plan}
          isLimit={isLimit}
        />
      </li>
    );
  };

  // A goal (or a category without one) today or later: the plan to change with − and +, the
  // bar of calendar time against it, then the numbers behind the bar
  const editableRow = (row: DayPlanRow) => {
    const plan = planOf(row);
    // The bar is only time on the calendar: done, passed Plan blocks still to confirm (dashed),
    // and planned blocks still ahead (outlined). The tick is the day's plan, so a gap before it
    // is plan that isn't on the calendar yet.
    const waiting = row.toConfirm;
    const planned = row.scheduled;
    const total = row.done + waiting + planned;
    // Facts only: "5h done · 0.5h planned · 5.5h of 6h", with "· 1h to confirm" when some is
    // waiting; "Nothing planned" or just "1h done" without a plan
    const dayText =
      plan === 0
        ? row.done > EPSILON
          ? `${formatHours(row.done)} done`
          : "Nothing planned"
        : [
            `${formatHours(row.done)} done`,
            waiting > EPSILON ? `${formatHours(waiting)} to confirm` : null,
            `${formatHours(planned)} planned`,
            `${formatHours(total)} of ${formatHours(plan)}`,
          ]
            .filter(Boolean)
            .join(" · ");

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
              // Faded at the Plan calendar's hours (the least the plan can be); a tap there says why
              className={`${stepButton} disabled:opacity-40 ${
                row.calendar > EPSILON && plan - 0.25 < row.calendar - EPSILON ? "opacity-40" : ""
              }`}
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
            toConfirm={waiting}
            ahead={planned}
            scheduled={planned}
            target={plan > 0 ? plan : null}
          />
        )}

        <div className="mt-1.5 flex min-h-7 items-center justify-between gap-3 text-xs text-stone-500">
          <span className="tabular-nums">{dayText}</span>
        </div>
        {floorNote === row.id && (
          <p className="text-xs text-stone-600">
            {formatHours(row.calendar)} is on your Plan calendar. Remove a block to plan less.
          </p>
        )}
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

    </section>
  );
}
