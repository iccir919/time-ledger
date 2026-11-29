import Link from "next/link";
import { loadCalendarData } from "@/lib/calendar-data";
import { PLAN_CALENDAR_NAME } from "@/lib/plan-calendar";
import type { Week } from "@/lib/week";
import SetupCalendarsCard from "./setup-calendars-card";
import WeekCalendar from "./week-calendar";

type DayViewProps = {
  userId: string;
  timeZone: string;
  // The week the day is in (the calendar data loads a week at a time)
  week: Week;
  // The day shown, e.g. "2026-12-02"
  date: string;
};

// Plan → Day: one day's timeline, with tracked events and the Plan calendar's blocks.
// Today's plan (typed hours, done, scheduled) goes above it in a later step.
export default async function DayView({ userId, timeZone, week, date }: DayViewProps) {
  const data = await loadCalendarData(userId, timeZone, week);
  const day = data.days.find((candidate) => candidate.date === date) ?? data.days[0];

  return (
    <>
      {data.planMissing && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your Plan calendar was deleted in Google.{" "}
          <Link href="/calendars" className="font-medium underline">
            Create a new one
          </Link>{" "}
          to keep scheduling here.
        </p>
      )}

      {/* No Plan or Log calendar yet: the closeable offer to add them */}
      {!data.planMissing && (
        <SetupCalendarsCard
          hasPlan={Boolean(data.planCalendarId)}
          hasLog={data.hasLogCalendar}
          planCalendarName={PLAN_CALENDAR_NAME}
          returnTo={`/budget?view=day&date=${day.date}`}
        />
      )}

      {data.planProblem && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Couldn&apos;t load your Plan calendar right now. Try refreshing the page.
        </p>
      )}

      <div className="mt-6">
        <WeekCalendar
          days={[day]}
          today={week.today}
          mobileDates={[day.date]}
          nowMinutes={day.date === week.today ? data.nowMinutes : null}
          blocks={data.blocks}
          canAddBlocks={data.hasPlanCalendar}
          canLog={data.hasLogCalendar}
          groups={data.groups}
          timeZone={timeZone}
        />
      </div>
    </>
  );
}
