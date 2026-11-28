import Link from "next/link";
import { loadCalendarData } from "@/lib/calendar-data";
import { PLAN_CALENDAR_NAME } from "@/lib/plan-calendar";
import { focusDays, type MonthGrid, type Week } from "@/lib/week";
import { loadWeekGoals } from "@/lib/week-goals";
import MonthCalendar from "./month-calendar";
import SetupCalendarsCard from "./setup-calendars-card";
import WeekCalendar from "./week-calendar";

type CalendarViewProps = {
  userId: string;
  timeZone: string;
  week: Week;
  // Set to show this month instead of the week
  month: MonthGrid | null;
};

// Plan → Calendar: the whole week, with plan blocks and tracked events side by side,
// or a month of days with chips. A sidebar adds time and chooses which categories show.
export default async function CalendarView({ userId, timeZone, week, month }: CalendarViewProps) {
  // The sidebar's goals are for the week shown (in Month view, the week the page is on: this week by default)
  const [data, weekGoals] = await Promise.all([
    loadCalendarData(userId, timeZone, month ?? week),
    loadWeekGoals(userId, timeZone, week),
  ]);
  const goals = {
    goals: weekGoals,
    weekStart: week.weekStart,
    weekStillOpen: week.days[week.days.length - 1].date >= week.today,
  };

  return (
    <>
      {data.planMissing && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your Plan calendar was deleted in Google.{" "}
          <Link href="/calendars" className="font-medium underline">
            Create a new one
          </Link>{" "}
          to keep planning here.
        </p>
      )}

      {/* No Plan or Log calendar yet: the closeable offer to add them */}
      {!data.planMissing && (
        <SetupCalendarsCard
          hasPlan={Boolean(data.planCalendarId)}
          hasLog={data.hasLogCalendar}
          planCalendarName={PLAN_CALENDAR_NAME}
          returnTo={`/budget?view=calendar&week=${week.weekStart}`}
        />
      )}

      {data.planProblem && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Couldn&apos;t load your Plan calendar right now. Try refreshing the page.
        </p>
      )}

      {month ? (
        <MonthCalendar
          days={data.days}
          monthKey={month.monthKey}
          today={month.today}
          nowMinutes={data.nowMinutes}
          blocks={data.blocks}
          canAddBlocks={data.hasPlanCalendar}
          canLog={data.hasLogCalendar}
          groups={data.groups}
          timeZone={timeZone}
          goals={goals}
        />
      ) : (
        <WeekCalendar
          days={data.days}
          today={week.today}
          mobileDates={focusDays(data.days.map((day) => day.date), week.today)}
          nowMinutes={data.nowMinutes}
          blocks={data.blocks}
          canAddBlocks={data.hasPlanCalendar}
          canLog={data.hasLogCalendar}
          groups={data.groups}
          timeZone={timeZone}
          withSidebar
          goals={goals}
        />
      )}
    </>
  );
}