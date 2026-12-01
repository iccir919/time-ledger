"use client";

import Link from "next/link";
import { useState } from "react";
import type { CategoryGroup } from "@/components/category-select";
import PlanBlockDialog, { type BlockDraft } from "@/app/budget/plan-block-dialog";

type TodayActionsProps = {
  today: string;
  // "Tue, Dec 1", for the add-time popup's day
  todayLabel: string;
  groups: CategoryGroup[];
  timeZone: string;
  canPlan: boolean;
  canLog: boolean;
  // Minutes since midnight now
  nowMinutes: number;
};

// "HH:MM" from minutes after midnight
function toTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// The Add time button at the bottom of the Today card. It opens the same popup as Day and
// Week, at the next full hour, where you choose Plan (a block on the Plan calendar) or Done
// (time on the Log calendar). Without either calendar, a link to set them up instead.
export default function TodayActions({
  today,
  todayLabel,
  groups,
  timeZone,
  canPlan,
  canLog,
  nowMinutes,
}: TodayActionsProps) {
  const [draft, setDraft] = useState<BlockDraft | null>(null);

  function openAddTime() {
    const start = Math.min(Math.ceil(nowMinutes / 60) * 60, 23 * 60);
    const end = Math.min(start + 60, 24 * 60 - 1);
    setDraft({ date: today, start: toTime(start), end: toTime(end) });
  }

  if (!canPlan && !canLog) {
    return (
      <p className="text-sm text-stone-500">
        <Link href="/calendars" className="font-medium text-accent hover:underline">
          Set up Plan and Log calendars
        </Link>{" "}
        to add time from here.
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={openAddTime}
        className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
      >
        Add time
      </button>

      {draft && (
        <PlanBlockDialog
          draft={draft}
          days={[{ date: today, label: todayLabel }]}
          groups={groups}
          timeZone={timeZone}
          canPlan={canPlan}
          canLog={canLog}
          onClose={() => setDraft(null)}
        />
      )}
    </>
  );
}
