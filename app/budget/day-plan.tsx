"use client";

import Link from "next/link";
import { useState } from "react";
import type { CategoryGroup } from "@/components/category-select";
import type { GoalDirection } from "@/lib/goals";
import GoalMeter from "@/components/goal-meter";
import { formatHours } from "@/lib/hours";
import PlanBlockDialog, { type BlockDraft } from "./plan-block-dialog";

export type DayPlanRow = {
  id: string;
  name: string;
  color: string;
  // The day's plan: the larger of the hours typed and the Plan calendar's time
  plan: number;
  // Hours done so far this day
  done: number;
  // Plan calendar hours still ahead this day (none on a past day), shown inside the bar
  scheduled: number;
  // The week's goal direction
  direction: GoalDirection;
  // For a limit: how far the week is past it, by the end of this day
  over: number;
};

type DayPlanProps = {
  date: string;
  state: "past" | "today" | "future";
  rows: DayPlanRow[];
  // Link to the day's week, where hours are typed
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

// Plan → Day, beside the timeline: each category planned for the day, as one bar against the
// day's plan (the same bar as Week: solid done, outlined for plan still ahead on the calendar,
// gray for plan ahead with no time yet, hollow for missed on a past day, past the tick solid
// for a goal and striped for a limit). Under it, a button to put the rest on the calendar.
export default function DayPlan({
  date,
  state,
  rows,
  weekHref,
  days,
  groups,
  timeZone,
  canPlan,
  canLog,
  nowMinutes,
}: DayPlanProps) {
  const [draft, setDraft] = useState<BlockDraft | null>(null);

  // Goals and limits read differently ("done" vs "used"), so with both, each gets a heading
  const goalRows = rows.filter((row) => row.direction !== "at_most");
  const limitRows = rows.filter((row) => row.direction === "at_most");
  const sections =
    goalRows.length > 0 && limitRows.length > 0
      ? [
          { title: "Goals", rows: goalRows },
          { title: "Limits", rows: limitRows },
        ]
      : [{ title: null, rows }];

  return (
    <section
      aria-label={state === "today" ? "Today's plan" : "This day's plan"}
      className="rounded-xl border border-stone-200 bg-white p-5"
    >
      <h2 className="font-semibold">{state === "today" ? "Today's plan" : "Plan"}</h2>

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">
          Nothing planned or done this day.{" "}
          <Link href={weekHref} className="font-medium text-accent hover:underline">
            Plan them in Week
          </Link>
        </p>
      ) : (
        sections.map((section) => (
          <div key={section.title ?? "all"} className="mt-4">
            {section.title && <h3 className="mb-3 text-xs font-medium text-stone-500">{section.title}</h3>}
            <ul className="space-y-5">
          {section.rows.map((row) => {
            const isLimit = row.direction === "at_most";
            // Done time without a plan this day (often a limit): just its hours, and how far over
            // the week's limit is
            if (row.plan === 0) {
              return (
                <li key={row.id} className="flex items-baseline justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-stone-500">
                    <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done
                    {row.over > EPSILON && <> · {formatHours(row.over)} over</>}
                  </span>
                </li>
              );
            }
            // Plan still ahead, how much of it is on the calendar, and how much has no time yet
            const ahead = Math.max(0, row.plan - row.done);
            const onCalendar = Math.min(row.scheduled, ahead);
            const unscheduled = Math.max(0, ahead - onCalendar);
            const past = row.done - row.plan;

            return (
              <li key={row.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-stone-500">
                    <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done ·{" "}
                    {formatHours(row.plan)} plan
                    {isLimit && past > EPSILON && <> · {formatHours(past)} over</>}
                  </span>
                </div>

                <GoalMeter
                  className="mt-2.5"
                  color={row.color}
                  done={row.done}
                  ahead={state === "past" ? 0 : ahead}
                  scheduled={state === "past" ? 0 : onCalendar}
                  missed={state === "past" ? Math.max(0, row.plan - row.done) : 0}
                  target={row.plan}
                  isLimit={isLimit}
                />

                {/* Under the bar: a way to give the rest of the plan a time, while some has none.
                    Always there so rows keep their height. */}
                <div className="mt-1.5 flex min-h-8 items-center justify-end gap-3 text-sm">
                  {state !== "past" && !isLimit && unscheduled > EPSILON && canPlan && (
                    <button
                      type="button"
                      onClick={() => setDraft(draftFor(row.id, unscheduled, date, nowMinutes))}
                      className="shrink-0 py-1 font-medium text-accent hover:underline"
                    >
                      Add {formatHours(unscheduled)} to calendar
                    </button>
                  )}
                </div>
              </li>
            );
          })}
            </ul>
          </div>
        ))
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
