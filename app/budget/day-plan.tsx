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

// Plan → Day, beside the timeline: each category for the day, as one bar against the day's plan
// (the same bar as Week: solid done, outlined for plan still ahead on the calendar, gray for plan
// ahead with no time yet, hollow for missed on a past day, past the tick solid for a goal and
// striped for a limit). Shown as the same tables as the Today card; today and later, the last
// column is the box to set the day goal or limit in. A 0h goal is a day off on purpose.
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

  // One table for each kind there is: Goals, Limits, Tracking only (the same tables as Today)
  const sections: { title: string; last: string; rows: DayPlanRow[] }[] = [
    { title: "Goals", last: "Day goal", rows: allRows.filter((row) => row.kind === "goal") },
    { title: "Limits", last: "Day limit", rows: allRows.filter((row) => row.kind === "limit") },
    { title: "Tracking only", last: "Hours", rows: allRows.filter((row) => row.kind === "track") },
  ].filter((section) => section.rows.length > 0);

  // Planned: passed Plan blocks still to confirm, and Plan blocks still ahead
  const plannedOf = (row: DayPlanRow) => row.toConfirm + row.scheduled;
  // Number columns have fixed widths so they sit together on the right; the name takes the rest
  const side = "hidden w-[4.5rem] whitespace-nowrap pl-2 text-right font-normal sm:table-cell";
  const cell = "w-[4.5rem] whitespace-nowrap pl-2 text-right";
  const edit = "w-[5.25rem] whitespace-nowrap pl-2 text-right";

  // The last column: today and later, the box to type the day goal or limit in (the same box as
  // the Week grid; empty is none set, 0 is kept). Track only gets a quiet field with no border,
  // so it doesn't read as a goal. On a past day, just the number.
  const lastCell = (row: DayPlanRow) => {
    const value = typedOf(row);
    if (!editable) {
      return value === null ? <span className="text-stone-300">–</span> : formatHours(value);
    }
    if (row.kind === "track") {
      return (
        <HoursInput
          key={`${row.id}:${value}`}
          value={value}
          onSave={(hours) => savePlan(row, hours)}
          label={`${row.name} hours for the day`}
          placeholder="– h"
          unit
          quiet
          className="ml-auto w-16"
        />
      );
    }
    const word = row.kind === "limit" ? "limit" : "goal";
    return (
      <HoursInput
        key={`${row.id}:${value}`}
        value={value}
        onSave={(hours) => savePlan(row, hours)}
        label={`${row.name} day ${word}, in hours`}
        placeholder="–"
        allowZero
        unit
        className="ml-auto w-16"
      />
    );
  };

  // The bar under the name: solid done, dashed to confirm, outlined planned ahead (hollow for
  // missed on a past day); the tick is the day goal or limit. A limit shows done only.
  const meterOf = (row: DayPlanRow) => {
    const isLimit = row.kind === "limit";
    const plan = planOf(row);
    const set = typedOf(row) !== null;
    const left = Math.max(0, plan - row.done);
    const waiting = isLimit ? 0 : row.toConfirm;
    const missed = state === "past" && !isLimit ? Math.max(0, left - Math.min(row.toConfirm, left)) : 0;
    return (
      <GoalMeter
        className="mt-2 mr-6"
        color={row.color}
        done={row.done}
        toConfirm={waiting}
        ahead={isLimit || state === "past" ? 0 : row.scheduled}
        scheduled={isLimit || state === "past" ? 0 : row.scheduled}
        missed={missed}
        // A limit's tick shows even at 0h (all of it is over); Track only has no tick
        target={row.kind !== "track" && set && (plan > 0 || isLimit) ? plan : null}
        isLimit={isLimit}
      />
    );
  };

  const table = (section: { title: string; last: string; rows: DayPlanRow[] }) => {
    const sum = (pick: (row: DayPlanRow) => number) =>
      section.rows.reduce((total, row) => total + pick(row), 0);
    return (
      <div key={section.title} className="mt-5">
        <h3 className="text-xs font-medium text-stone-500">{section.title}</h3>
        <table className="mt-1 w-full text-sm tabular-nums">
          <thead>
            <tr className="text-[11px] text-stone-500">
              <th className="py-1.5 text-left font-normal">
                <span className="sr-only">Category</span>
              </th>
              <th className={side}>Done</th>
              <th className={side}>Planned</th>
              <th className={`${cell} w-[6.75rem] font-medium text-stone-700`}>Done + planned</th>
              <th className={`${edit} font-normal`}>{section.last}</th>
            </tr>
          </thead>
          <tbody>
            {section.rows.map((row) => (
              <tr key={row.id} className="border-t border-stone-100 align-top">
                <td className="py-2.5 pr-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  {meterOf(row)}
                </td>
                <td className={`${side} py-2.5 text-stone-500`}>{formatHours(row.done)}</td>
                <td className={`${side} py-2.5 text-stone-500`}>{formatHours(plannedOf(row))}</td>
                <td className={`${cell} py-2.5 font-semibold`}>{formatHours(row.done + plannedOf(row))}</td>
                <td className={`${edit} py-1.5`}>
                  <div className="flex justify-end">{lastCell(row)}</div>
                </td>
              </tr>
            ))}
          </tbody>
          {section.rows.length > 1 && (
            <tfoot>
              <tr className="border-t-[1.5px] border-stone-200 font-semibold">
                <td className="py-2 pr-2">Total</td>
                <td className={`${side} py-2 font-semibold`}>{formatHours(sum((row) => row.done))}</td>
                <td className={`${side} py-2 font-semibold`}>{formatHours(sum(plannedOf))}</td>
                <td className={`${cell} py-2`}>{formatHours(sum((row) => row.done + plannedOf(row)))}</td>
                <td className={`${edit} py-2`}>{formatHours(sum(planOf))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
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
        sections.map(table)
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
