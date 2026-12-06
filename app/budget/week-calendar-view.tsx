import type { ReactNode } from "react";
import { loadCalendarData } from "@/lib/calendar-data";
import { formatHours } from "@/lib/hours";
import { doneUntil } from "@/lib/plan-math";
import { loadToConfirm } from "@/lib/plan-confirm";
import type { Week } from "@/lib/week";
import WeekCalendar from "./week-calendar";

type WeekCalendarViewProps = {
  userId: string;
  timeZone: string;
  week: Week;
};

const HOUR = 3_600_000;

// The 3 days a phone shows: today with the day before and after, or the start of another week
function phoneDays(dates: string[], today: string) {
  const index = dates.indexOf(today);
  if (index === -1) {
    return dates.slice(0, 3);
  }
  const start = Math.min(Math.max(index - 1, 0), dates.length - 3);
  return dates.slice(start, start + 3);
}

// Plan → Week → Calendar: the whole week as a timeline of what happened (and any Plan
// calendar blocks). Each day's header has a small bar splitting its done hours by category,
// on one scale for the week so busy days look busy.
export default async function WeekCalendarView({ userId, timeZone, week }: WeekCalendarViewProps) {
  const data = await loadCalendarData(userId, timeZone, week);
  const now = Date.now();

  // Done hours per day, split by color (each category's color, gray for uncategorized).
  // Only the passed part of an event counts, in 15-minute steps, like everywhere else.
  const perDay = data.days.map((day) => {
    const byColor = new Map<string, number>();
    for (const block of data.blocks) {
      if (block.kind !== "tracked") {
        continue;
      }
      const endMs = doneUntil(block.startMs, block.endMs, now);
      const hours = Math.max(0, Math.min(endMs, day.endMs) - Math.max(block.startMs, day.startMs)) / HOUR;
      if (hours > 0) {
        byColor.set(block.color, (byColor.get(block.color) ?? 0) + hours);
      }
    }
    const total = [...byColor.values()].reduce((sum, hours) => sum + hours, 0);
    return { date: day.date, byColor, total };
  });
  const busiest = Math.max(1, ...perDay.map((day) => day.total));

  const dayExtras: Record<string, ReactNode> = {};
  for (const day of perDay) {
    dayExtras[day.date] = (
      <div className="mx-auto mt-1.5 max-w-24 px-1">
        <div className="flex h-1.5 overflow-hidden rounded-full bg-stone-100">
          {[...day.byColor.entries()].map(([color, hours]) => (
            <div key={color} style={{ width: `${(hours / busiest) * 100}%`, backgroundColor: color }} />
          ))}
        </div>
        <div className="mt-1 text-[11px] font-normal tabular-nums text-stone-500">
          {day.total > 0 ? formatHours(day.total) : "-"}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6">
      <WeekCalendar
        days={data.days}
        today={week.today}
        mobileDates={phoneDays(
          data.days.map((day) => day.date),
          week.today
        )}
        nowMinutes={data.nowMinutes}
        blocks={data.blocks}
        canAddBlocks={data.hasPlanCalendar}
        canLog={data.hasLogCalendar}
        groups={data.groups}
        timeZone={timeZone}
        dayExtras={dayExtras}
        toConfirm={await loadToConfirm()}
        scrollHeight="min(70vh, 34rem)"
      />
    </div>
  );
}
