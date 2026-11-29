"use client";

import { useCallback, useState } from "react";
import PlanBlockDialog, { type BlockDraft } from "@/app/budget/plan-block-dialog";
import type { CategoryGroup } from "@/components/category-select";
import { formatHours } from "@/lib/hours";
import type { NotScheduledRow } from "@/lib/not-scheduled";

// "HH:MM" from minutes after midnight
function toTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// The add-time window's starting point for one item: its category and length, at the next full
// hour today (9 AM on a later day), kept inside the day
function draftFor(row: NotScheduledRow, date: string, nowMinutes: number | null): BlockDraft {
  // The length, rounded up to 15 minutes, at least 15
  const length = Math.max(15, Math.ceil((row.unscheduled * 60) / 15) * 15);
  const earliest = nowMinutes !== null ? Math.ceil(nowMinutes / 60) * 60 : 9 * 60;
  const end = Math.min(earliest + length, 23 * 60 + 45);
  const start = Math.max(0, Math.min(earliest, end - length));
  return { kind: "plan", categoryId: row.id, date, start: toTime(start), end: toTime(end) };
}

// "Needs a time today": a small gray box listing of planned hours with no time on a calendar yet.
// "+" opens the add-time window with the category and length filled in; saving it puts the
// time on the Plan calendar, and the item goes away. Without a Plan calendar, there's nothing to
// add to, so the items just link to the calendar page. Nothing shows when everything has a time.
export default function NeedsATime({
  rows,
  date,
  isToday,
  title,
  nowMinutes,
  days,
  groups,
  timeZone,
  canPlan,
  canLog,
  className = "",
}: {
  // Rows can carry their own day (the Calendar view lists the whole week); otherwise `date`
  rows: (NotScheduledRow & { date?: string; dayLabel?: string })[];
  date: string;
  isToday: boolean;
  // Replaces "Needs a time today"
  title?: string;
  // Minutes since midnight now, for today; null for a later day
  nowMinutes: number | null;
  // The days the add-time window offers
  days: { date: string; label: string }[];
  groups: CategoryGroup[];
  timeZone: string;
  canPlan: boolean;
  canLog: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<BlockDraft | null>(null);
  const close = useCallback(() => setDraft(null), []);

  if (rows.length === 0) {
    return null;
  }

  return (
    <div className={`rounded-lg bg-stone-50 px-3 py-2.5 ${className}`}>
      <p className="text-xs text-stone-500">{title ?? `Needs a time ${isToday ? "today" : "this day"}`}</p>
      <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1.5">
        {rows.map((row) => (
          <li key={`${row.id}-${row.date ?? date}`} className="flex items-center gap-2 text-sm">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
            <span>
              {row.dayLabel && <span className="text-stone-500">{row.dayLabel} · </span>}
              {row.name}
            </span>
            <span className="tabular-nums text-stone-500">{formatHours(row.unscheduled)}</span>
            {canPlan ? (
              <button
                type="button"
                onClick={() => {
                  const rowDate = row.date ?? date;
                  // Today starts at the next full hour; a later day at 9 AM
                  const rowIsToday = row.date ? row.date === date && isToday : isToday;
                  setDraft(draftFor(row, rowDate, rowIsToday ? nowMinutes : null));
                }}
                aria-label={`Add ${formatHours(row.unscheduled)} of ${row.name} to your calendar`}
                title="Add it to your calendar"
                className="flex size-6 items-center justify-center rounded-md border border-stone-300 bg-white text-base leading-none text-stone-600 transition-colors hover:border-stone-400 hover:text-stone-900"
              >
                +
              </button>
            ) : (
              <a href={`/budget?view=calendar&week=${row.date ?? date}`} className="text-xs font-medium text-accent hover:underline">
                Open calendar
              </a>
            )}
          </li>
        ))}
      </ul>

      {draft && (
        <PlanBlockDialog
          draft={draft}
          days={days}
          groups={groups}
          timeZone={timeZone}
          canPlan={canPlan}
          canLog={canLog}
          onClose={close}
        />
      )}
    </div>
  );
}
