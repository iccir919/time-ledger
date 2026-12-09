"use client";

import Link from "next/link";
import { useState } from "react";
import type { CategoryKind, GoalDirection } from "@/lib/goals";
import GoalMeter from "@/components/goal-meter";
import HoursInput from "@/components/hours-input";
import { formatHours } from "@/lib/hours";
import { saveDayPlan } from "./actions";

export type DayPlanRow = {
  id: string;
  name: string;
  color: string;
  // The day goal (or day limit): the hours typed for the day. typed is null when none is set;
  // 0 is a real value (a day off, or no time allowed). plan is the same number, 0 when none.
  plan: number;
  typed: number | null;
  // Hours done so far this day
  done: number;
  // Plan calendar hours still ahead this day (none on a past day), shown inside the bar
  scheduled: number;
  // Hours of passed Plan blocks still to confirm (dashed in the bar)
  toConfirm: number;
  // What the category is for (its section), and which way its goals point
  kind: CategoryKind;
  direction: GoalDirection;
  // For a limit: how far the week is past it, by the end of this day
  over: number;
};

type OtherCategory = { id: string; name: string; color: string; kind: CategoryKind };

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
// striped for a limit). Today and later, each goal and limit can be set for the day right here
// with − and +, like the phone Week card. A 0h goal is a day off on purpose.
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
  const [typed, setTyped] = useState<Record<string, number | null>>(() => typedFrom(rows));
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
      typed: null,
      done: 0,
      scheduled: 0,
      toConfirm: 0,
      direction: category.kind === "limit" ? ("at_most" as const) : ("at_least" as const),
      over: 0,
    }));
  const allRows = [...rows, ...addedRows];
  const stillOther = others.filter((category) => !allRows.some((row) => row.id === category.id));

  const editable = state !== "past";
  const typedOf = (row: DayPlanRow) => (row.id in typed ? typed[row.id] : row.typed);
  // The day goal: only what's typed (0 when none). Calendar time is measured against it.
  const planOf = (row: DayPlanRow) => typedOf(row) ?? 0;

  async function savePlan(row: DayPlanRow, hours: number | null) {
    const before = typedOf(row);
    setError(null);
    setTyped((current) => ({ ...current, [row.id]: hours }));
    const result = await saveDayPlan(date, row.id, hours);
    if (result.error) {
      setTyped((current) => ({ ...current, [row.id]: before }));
      setError(result.error);
    }
  }

  // − and + move the day goal by 15 minutes; stepping down reaches 0h (kept, not removed)
  function stepPlan(row: DayPlanRow, change: number) {
    savePlan(row, Math.max(0, Math.round((planOf(row) + change) * 4) / 4));
  }

  // A heading for each kind there is: Goals, Limits, Tracking only (none when there's one kind)
  const kindSections: { title: string | null; rows: DayPlanRow[] }[] = [
    { title: "Goals", rows: allRows.filter((row) => row.kind === "goal") },
    { title: "Limits", rows: allRows.filter((row) => row.kind === "limit") },
    { title: "Tracking only", rows: allRows.filter((row) => row.kind === "track") },
  ].filter((section) => section.rows.length > 0);
  // Only goals (or only limits): no heading needed. Tracking only always says so.
  const sections =
    kindSections.length === 1 && kindSections[0].title !== "Tracking only"
      ? [{ ...kindSections[0], title: null }]
      : kindSections;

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
            {formatHours(plan)} goal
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

  // A goal, limit (or a category without one) today or later: the day goal or limit to change
  // with − and +, the bar of calendar time against it, then the numbers behind the bar
  const editableRow = (row: DayPlanRow) => {
    const isLimit = row.direction === "at_most";
    const plan = planOf(row);
    const set = typedOf(row) !== null;
    // The bar is only time on the calendar: done, passed Plan blocks still to confirm (dashed),
    // and planned time still ahead (outlined). The tick is the day goal, so a gap before it is
    // goal that isn't on the calendar yet; no day goal, no tick.
    const waiting = row.toConfirm;
    const planned = row.scheduled;
    const total = row.done + waiting + planned;
    // Facts only: "5h done · 0.5h planned · 5.5h done + planned", with "· 1h to confirm" after
    // done when some is waiting (the goal is labelled next to its box)
    // A limit: time used against it ("0.75h used · 0.25h left" or "0.25h over today's limit")
    const dayLabel = state === "today" ? "today's" : "the day's";
    const limitText = !set
      ? `${formatHours(row.done)} used${row.over > EPSILON ? ` · ${formatHours(row.over)} over the week's limit` : ""}`
      : row.done > plan + EPSILON
        ? `${formatHours(row.done)} used · ${formatHours(row.done - plan)} over ${dayLabel} limit`
        : `${formatHours(row.done)} used · ${formatHours(plan - row.done)} left`;
    const dayText = isLimit
      ? limitText
      : set && plan === 0 && total <= EPSILON
        ? "Day off: 0h goal"
        : plan === 0 && total <= EPSILON
        ? "Nothing planned"
        : [
            `${formatHours(row.done)} done`,
            waiting > EPSILON ? `${formatHours(waiting)} to confirm` : null,
            `${formatHours(planned)} planned`,
            `${formatHours(total)} done + planned`,
            // A tracked category's hours for the day, if set: just a number to compare with
            row.kind === "track" && set && plan > 0 ? `of ${formatHours(plan)}` : null,
          ]
            .filter(Boolean)
            .join(" · ");

    return (
      <li key={row.id}>
        <div className="flex items-center justify-between gap-3">
          {nameOf(row)}
          {/* Track only: an optional number of hours for the day, a plain field with no label
              or stepper, so it doesn't read as a goal to hit */}
          {row.kind === "track" && (
            <HoursInput
              key={`${row.id}:${typedOf(row)}`}
              value={typedOf(row)}
              onSave={(hours) => savePlan(row, hours)}
              label={`${row.name} hours for the day`}
              placeholder="– h"
              unit
              quiet
              className="w-16"
            />
          )}
          {row.kind !== "track" && (
          <span className="flex shrink-0 items-center gap-1.5">
            <span className="mr-1 text-xs text-stone-500">
              {state === "today" ? "Today's" : "Day"} {isLimit ? "limit" : "goal"}
            </span>
            <button
              type="button"
              onClick={() => stepPlan(row, -0.25)}
              disabled={plan === 0}
              aria-label={`${row.name}: day ${isLimit ? "limit" : "goal"} 15 minutes less`}
              className={`${stepButton} disabled:opacity-40`}
            >
              −
            </button>
            <HoursInput
              key={`${row.id}:${typedOf(row)}`}
              value={typedOf(row)}
              onSave={(hours) => savePlan(row, hours)}
              label={`${row.name} day ${isLimit ? "limit" : "goal"}, in hours`}
              placeholder="–"
              allowZero
              unit
              className="w-14"
            />
            <button
              type="button"
              onClick={() => stepPlan(row, 0.25)}
              aria-label={`${row.name}: day ${isLimit ? "limit" : "goal"} 15 minutes more`}
              className={stepButton}
            >
              +
            </button>
          </span>
          )}
        </div>

        {(plan > 0 || total > EPSILON) && (
          <GoalMeter
            className="mt-2.5"
            color={row.color}
            done={row.done}
            toConfirm={waiting}
            ahead={planned}
            scheduled={planned}
            // A limit's tick shows even at 0h (all of it is over)
            target={set && (plan > 0 || isLimit) ? plan : null}
            isLimit={isLimit}
          />
        )}

        <div className="mt-1.5 flex min-h-7 items-center justify-between gap-3 text-xs text-stone-500">
          <span className="tabular-nums">{dayText}</span>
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
                editable ? editableRow(row) : readOnlyRow(row)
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
