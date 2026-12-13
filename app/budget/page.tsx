import { redirect } from "next/navigation";
import { addDays, format } from "date-fns";
import { createClient } from "@/lib/supabase/server";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { formatWeekRange, getMonthGrid, getWeek, getWeekInRange } from "@/lib/week";
import { loadTrackingStart } from "@/lib/tracking-start";
import DayView from "./day-view";
import MonthGridView from "./month-grid-view";
import PlanTopBar, { planHref, type PlanView } from "./plan-top-bar";
import WeekView from "./week-view";
import WeekCalendarView from "./week-calendar-view";
import Switch from "@/components/switch";

type BudgetPageProps = {
  searchParams: Promise<{
    // "day" (the default), "week" or "month"
    view?: string;
    // The day for Day (?date=2026-12-02), any day in the week for Week, "2026-12" for Month
    date?: string;
    week?: string;
    month?: string;
    // Week shows the plan by default, or the week as a calendar (?show=calendar)
    show?: string;
    // Old links: ?view=grid was the week, ?view=calendar the day, ?range=month a month
    range?: string;
  }>;
};

// Small icons for Week's Plan | Calendar switch; phones show only these
const planIcon = (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M3 4h10M3 8h10M3 12h6" />
  </svg>
);
const calendarIcon = (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
    <path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5" />
  </svg>
);

// Weeks go back to the week tracking started (at least last week) and forward without limit.
// Events stay saved, so every week since tracking started can be opened.
async function weekRange(timeZone: string) {
  const trackingStart = await loadTrackingStart(timeZone);
  const weeksBack = trackingStart
    ? Math.round((getWeek(timeZone).start.getTime() - getWeek(timeZone, trackingStart).start.getTime()) / (7 * 24 * 3_600_000))
    : 0;
  return { weeksBack: Math.max(1, weeksBack), weeksAhead: Infinity };
}

// Which view the URL asks for. Old links still work: grid opens Week, calendar opens Day.
function pickView(view: string | undefined, range: string | undefined): PlanView {
  if (view === "month" || range === "month") {
    return "month";
  }
  if (view === "week" || view === "grid") {
    return "week";
  }
  return "day";
}

export default async function BudgetPage({ searchParams }: BudgetPageProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  // Sync first so actual hours match Google
  let sync: SyncResult | null = null;
  try {
    sync = await loadCalendarContext(user.id);
  } catch (error) {
    console.error("Sync failed:", error);
  }

  const params = await searchParams;
  const view = pickView(params.view, params.range);

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12 xl:max-w-7xl 2xl:max-w-[88rem]">
        {sync?.status !== "ok" && <h1 className="text-2xl font-semibold tracking-tight">Plan</h1>}

        {sync === null && (
          <p className="mt-10 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Couldn&apos;t sync with Google Calendar right now. Try refreshing the page.
          </p>
        )}

        {sync?.status === "reconnect" && <ReconnectGoogle />}

        {sync?.status === "ok" && view === "day" && (
          <DayPage userId={user.id} timeZone={sync.timeZone} requested={params.date ?? params.week} />
        )}
        {sync?.status === "ok" && view === "week" && (
          <WeekPage
            userId={user.id}
            timeZone={sync.timeZone}
            requested={params.week}
            asCalendar={params.show === "calendar"}
          />
        )}
        {sync?.status === "ok" && view === "month" && (
          <MonthPage timeZone={sync.timeZone} requested={params.month} />
        )}
      </main>
    </div>
  );
}

type ViewPageProps = {
  userId: string;
  timeZone: string;
  // The date from the URL, if any
  requested?: string;
};

// Day: the top bar for one day, then the day itself.
// Old links passed a day as ?week=, so that's read as the day too.
async function DayPage({ userId, timeZone, requested }: ViewPageProps) {
  const week = getWeekInRange(timeZone, requested, await weekRange(timeZone));
  // The day asked for; otherwise today if it's in this week, otherwise the week's Monday
  const has = (date: string | undefined) => week.days.some((day) => day.date === date);
  const date = has(requested) ? requested! : has(week.today) ? week.today : week.days[0].date;
  const index = week.days.findIndex((day) => day.date === date);
  const dayStart = week.days[index].start;

  const title = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(dayStart);
  const previousDate = format(addDays(dayStart, -1), "yyyy-MM-dd");
  const nextDate = format(addDays(dayStart, 1), "yyyy-MM-dd");

  return (
    <>
      <PlanTopBar
        view="day"
        viewHrefs={{
          day: planHref("day", date),
          week: planHref("week", date),
          month: planHref("month", date.slice(0, 7)),
        }}
        title={date === week.today ? `Today, ${title}` : title}
        todayHref={planHref("day")}
        previous={{
          href: index > 0 || week.canGoBack ? planHref("day", previousDate) : null,
          label: "Previous day",
        }}
        next={{ href: planHref("day", nextDate), label: "Next day" }}
      />
      <DayView userId={userId} timeZone={timeZone} week={week} date={date} />
    </>
  );
}

// Week: the top bar for one week, then its goals and typed hours, or the week as a calendar
async function WeekPage({ userId, timeZone, requested, asCalendar }: ViewPageProps & { asCalendar: boolean }) {
  const week = getWeekInRange(timeZone, requested, await weekRange(timeZone));
  // Arrows, Today and Day / Month keep Plan or Calendar as it is
  const weekHref = (date?: string) => `${planHref("week", date)}${asCalendar ? "&show=calendar" : ""}`;

  return (
    <>
      <PlanTopBar
        view="week"
        viewHrefs={{
          day: week.isCurrentWeek ? planHref("day") : planHref("day", week.weekStart),
          week: planHref("week", week.weekStart),
          // A week belongs to the month its Thursday is in
          month: planHref("month", week.days[3].date.slice(0, 7)),
        }}
        title={formatWeekRange(week, timeZone)}
        todayHref={weekHref()}
        previous={{
          href: week.canGoBack ? weekHref(week.previousWeekStart) : null,
          label: "Previous week",
        }}
        next={{ href: weekHref(week.nextWeekStart), label: "Next week" }}
        extra={
          <Switch
            label="Show the week as"
            size="sm"
            iconsOnPhones
            value={asCalendar ? "calendar" : "plan"}
            options={[
              { key: "plan", label: "Plan", icon: planIcon, href: planHref("week", week.weekStart) },
              {
                key: "calendar",
                label: "Calendar",
                icon: calendarIcon,
                href: `${planHref("week", week.weekStart)}&show=calendar`,
              },
            ]}
          />
        }
      />
      {asCalendar ? (
        <WeekCalendarView userId={userId} timeZone={timeZone} week={week} />
      ) : (
        <WeekView userId={userId} timeZone={timeZone} week={week} />
      )}
    </>
  );
}

// Month: the top bar for one month, then each of its weeks
async function MonthPage({ timeZone, requested }: Omit<ViewPageProps, "userId">) {
  const month = getMonthGrid(timeZone, requested, await loadTrackingStart(timeZone));
  const firstDay = `${month.monthKey}-01`;

  return (
    <>
      <PlanTopBar
        view="month"
        viewHrefs={{
          day: month.isCurrentMonth ? planHref("day") : planHref("day", firstDay),
          week: month.isCurrentMonth ? planHref("week") : planHref("week", firstDay),
          month: planHref("month", month.monthKey),
        }}
        title={month.title}
        todayHref={planHref("month")}
        previous={{
          href: month.canGoBack ? planHref("month", month.previousMonth) : null,
          label: "Previous month",
        }}
        next={{
          href: month.canGoForward ? planHref("month", month.nextMonth) : null,
          label: "Next month",
        }}
      />
      <MonthGridView timeZone={timeZone} month={month} />
    </>
  );
}
