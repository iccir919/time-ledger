"use client";

import Link from "next/link";
import { useState } from "react";
import type { CategoryGroup } from "@/components/category-select";
import type { GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import PlanBlockDialog, { type BlockDraft } from "./plan-block-dialog";

export type DayPlanRow = {
  id: string;
  name: string;
  color: string;
  // Hours typed for this day
  plan: number;
  // Hours done so far this day
  done: number;
  // Plan calendar hours still ahead this day (none on a past day)
  scheduled: number;
  // The week's goal direction: a limit's day shows "used" and "room"
  direction: GoalDirection;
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
const plain = (hours: number) => String(Number(hours.toFixed(2)));

// "HH:MM" from minutes after midnight
function toTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// The popup's starting point for scheduling: the unscheduled hours (rounded up to 15 minutes),
// at the next full hour today or 9 AM on a later day, kept inside the day
function draftFor(categoryId: string, hours: number, date: string, nowMinutes: number | null): BlockDraft {
  const length = Math.max(15, Math.ceil((hours * 60) / 15) * 15);
  const wanted = nowMinutes !== null ? Math.ceil(nowMinutes / 60) * 60 : 9 * 60;
  const start = Math.max(0, Math.min(wanted, 24 * 60 - length));
  const end = Math.min(start + length, 24 * 60 - 1);
  return { kind: "plan", categoryId, date, start: toTime(start), end: toTime(end) };
}

// Plan → Day, above the timeline: each category planned for the day, as one bar.
// Solid is done, striped is scheduled still ahead. The line under it splits the rest into
// scheduled and unscheduled, so "am I on track today?" is answered at a glance.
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

  return (
    <section
      aria-label={state === "today" ? "Today's plan" : "This day's plan"}
      className="rounded-xl border border-stone-200 bg-white p-5"
    >
      <h2 className="font-semibold">{state === "today" ? "Today's plan" : "Plan"}</h2>

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">
          No hours planned for this day.{" "}
          <Link href={weekHref} className="font-medium text-accent hover:underline">
            Plan them in Week
          </Link>
        </p>
      ) : (
        <ul className="mt-4 space-y-5">
          {rows.map((row) => {
            const isLimit = row.direction === "at_most";
            const doneShare = Math.min(1, row.done / row.plan);
            const scheduledShare = isLimit ? 0 : Math.min(1 - doneShare, row.scheduled / row.plan);
            const unscheduled = Math.max(0, row.plan - row.done - row.scheduled);
            const left = row.plan - row.done;

            return (
              <li key={row.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">
                    <span className="font-semibold">{plain(row.done)}</span>
                    <span className="text-stone-500">
                      {" "}
                      of {formatHours(row.plan)} {isLimit ? "used" : "done"}
                    </span>
                  </span>
                </div>

                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-stone-100">
                  <div style={{ width: `${doneShare * 100}%`, backgroundColor: row.color }} />
                  <div
                    style={{
                      width: `${scheduledShare * 100}%`,
                      background: `repeating-linear-gradient(135deg, ${row.color}66 0 4px, ${row.color}22 4px 8px)`,
                    }}
                  />
                </div>

                {/* One line under the bar, always there so rows keep their height */}
                <div className="mt-1.5 flex min-h-8 items-center justify-between gap-3 text-sm">
                  {isLimit ? (
                    left < -EPSILON ? (
                      <span className="text-stone-500">{formatHours(-left)} over</span>
                    ) : (
                      <span className="text-stone-500">
                        {formatHours(left)} room {state === "today" ? "today" : ""}
                      </span>
                    )
                  ) : left <= EPSILON ? (
                    <span className="text-teal-700">Done for the day</span>
                  ) : state === "past" ? (
                    <span className="text-amber-700">{formatHours(left)} missed</span>
                  ) : (
                    <>
                      <span className="text-stone-500">
                        {row.scheduled > EPSILON && <>{formatHours(row.scheduled)} scheduled</>}
                        {row.scheduled > EPSILON && unscheduled > EPSILON && " · "}
                        {unscheduled > EPSILON && (
                          <span className="text-amber-700">{formatHours(unscheduled)} unscheduled</span>
                        )}
                      </span>
                      {unscheduled > EPSILON && canPlan && (
                        <button
                          type="button"
                          onClick={() => setDraft(draftFor(row.id, unscheduled, date, nowMinutes))}
                          className="shrink-0 py-1 font-medium text-accent hover:underline"
                        >
                          Schedule
                        </button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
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
