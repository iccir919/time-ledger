import Link from "next/link";
import { redirect } from "next/navigation";
import { addDays, format } from "date-fns";
import { createClient } from "@/lib/supabase/server";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { formatHours, hoursWithin } from "@/lib/hours";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { formatWeekRange, getMonthGrid, getWeekInRange, type Week } from "@/lib/week";
import { PLAN_CALENDAR_NAME } from "@/lib/plan-calendar";
import { loadPlanBlocks, nameKey } from "@/lib/plan-blocks";
import { loadCalendarData } from "@/lib/calendar-data";
import { combinePlans, doneSoFar } from "@/lib/plan-math";
import { copyLastWeekGoals } from "./actions";
import { createPlanCalendar } from "@/app/calendars/actions";
import SetupCalendarsCard from "./setup-calendars-card";
import WeekGrid from "./week-grid";
import { directionOf, type GoalDirection } from "@/lib/goals";
import type { WeekGoals } from "@/lib/week-goals";
import { buttonClasses } from "@/components/button";
import DayView from "./day-view";
import MonthGridView from "./month-grid-view";
import PlanTopBar, { planHref, type PlanView } from "./plan-top-bar";

type BudgetPageProps = {
  searchParams: Promise<{
    // "day" (the default), "week" or "month"
    view?: string;
    // The day for Day (?date=2026-12-02), any day in the week for Week, "2026-12" for Month
    date?: string;
    week?: string;
    month?: string;
    // Old links: ?view=grid was the week, ?view=calendar the day, ?range=month a month
    range?: string;
    // Set after "Create Plan calendar" runs from this page
    plan?: string;
  }>;
};

// Weeks go back as far as last week (tracking counts from there) and forward without limit
const WEEK_RANGE = { weeksBack: 1, weeksAhead: Infinity };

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
          <WeekPage userId={user.id} timeZone={sync.timeZone} requested={params.week} planStatus={params.plan} />
        )}
        {sync?.status === "ok" && view === "month" && (
          <MonthPage
            userId={user.id}
            timeZone={sync.timeZone}
            requested={params.month}
            requestedWeek={params.week}
          />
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
function DayPage({ userId, timeZone, requested }: ViewPageProps) {
  const week = getWeekInRange(timeZone, requested, WEEK_RANGE);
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

// Week: the top bar for one week, then the grid
function WeekPage({ userId, timeZone, requested, planStatus }: ViewPageProps & { planStatus?: string }) {
  const week = getWeekInRange(timeZone, requested, WEEK_RANGE);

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
        todayHref={planHref("week")}
        previous={{
          href: week.canGoBack ? planHref("week", week.previousWeekStart) : null,
          label: "Previous week",
        }}
        next={{ href: planHref("week", week.nextWeekStart), label: "Next week" }}
      />
      <Plan userId={userId} timeZone={timeZone} week={week} planStatus={planStatus} />
    </>
  );
}

// Month: the top bar for one month, then each of its weeks
function MonthPage({ userId, timeZone, requested, requestedWeek }: ViewPageProps & { requestedWeek?: string }) {
  const month = getMonthGrid(timeZone, requested);
  // The week the month grid's goals sidebar is for (this week unless the URL says otherwise)
  const week = getWeekInRange(timeZone, requestedWeek, WEEK_RANGE);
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
      <MonthGridView userId={userId} timeZone={timeZone} month={month} week={week} />
    </>
  );
}

type PlanProps = {
  userId: string;
  timeZone: string;
  week: Week;
  // Set after "Create Plan calendar" runs from this page
  planStatus?: string;
};

async function Plan({ userId, timeZone, week, planStatus }: PlanProps) {
  const supabase = await createClient();

  const [groupsResult, goalsResult, previousGoalsResult, eventsResult, settingsResult, dayPlansResult, calendar] =
    await Promise.all([
      supabase
        .from("category_groups")
        .select("id, name, categories(id, name, color)")
        .order("sort_order")
        .order("sort_order", { referencedTable: "categories" }),
      supabase
        .from("weekly_budgets")
        .select("category_id, goal, direction")
        .eq("week_start", week.weekStart),
      supabase
        .from("weekly_budgets")
        .select("id", { count: "exact", head: true })
        .eq("week_start", week.previousWeekStart)
        .gt("goal", 0),
      supabase
        .from("events")
        .select("category_id, start_at, end_at")
        .lt("start_at", week.end.toISOString())
        .gt("end_at", week.start.toISOString()),
      supabase.from("user_settings").select("plan_calendar_id, log_calendar_id").maybeSingle(),
      // Hours typed into the grid for each day (plans without a time)
      supabase
        .from("daily_plans")
        .select("category_id, plan_date, planned_hours")
        .gte("plan_date", week.days[0].date)
        .lte("plan_date", week.days[week.days.length - 1].date),
      // The week's events and plan blocks as calendar blocks, for the day card above the grid
      loadCalendarData(userId, timeZone, week),
    ]);

  if (groupsResult.error) {
    throw new Error(groupsResult.error.message);
  }
  if (goalsResult.error) {
    throw new Error(goalsResult.error.message);
  }
  if (eventsResult.error) {
    throw new Error(eventsResult.error.message);
  }
  if (settingsResult.error) {
    throw new Error(settingsResult.error.message);
  }
  if (dayPlansResult.error) {
    throw new Error(dayPlansResult.error.message);
  }

  const groups = groupsResult.data;

  if (groups.length === 0) {
    return (
      <section className="mt-10 rounded-xl border border-stone-200 bg-white p-8">
        <h2 className="font-semibold">No categories yet</h2>
        <p className="mt-2 text-sm text-stone-600">
          <Link href="/categories" className="font-medium text-accent hover:underline">
            Set up your categories
          </Link>{" "}
          to start planning your week.
        </p>
      </section>
    );
  }

  // Weekly goals and which way each points, keyed by category ID
  const goals: Record<string, number> = {};
  const directions: Record<string, GoalDirection> = {};
  for (const goal of goalsResult.data) {
    goals[goal.category_id] = Number(goal.goal);
    directions[goal.category_id] = goal.direction === "at_most" ? "at_most" : "at_least";
  }

  const categoryById = new Map(
    groups.flatMap((group) => group.categories).map((category) => [category.id, category])
  );

  // Actual hours per category per day. An event crossing midnight is split between days.
  // Only what's happened so far counts: later events wait until their time comes.
  const doneEvents = doneSoFar(eventsResult.data);
  const actual: Record<string, number> = {};
  let uncategorizedHours = 0;

  const logCalendarId = settingsResult.data?.log_calendar_id ?? null;

  for (const event of doneEvents) {
    for (const day of week.days) {
      const hours = hoursWithin(event.start_at, event.end_at, day.start, day.end);
      if (hours === 0) {
        continue;
      }
      if (event.category_id) {
        const key = `${event.category_id}:${day.date}`;
        actual[key] = (actual[key] ?? 0) + hours;
      } else {
        uncategorizedHours += hours;
      }
    }
  }

  // Scheduled hours per category per day, from the Plan calendar's blocks.
  // Shown in the grid's cells, but never counted as plan.
  const planCalendarId = settingsResult.data?.plan_calendar_id ?? null;
  const scheduled: Record<string, number> = {};
  const now = Date.now();

  const unmatchedTitles = new Set<string>();
  let planProblem = false;
  let planMissing = false;

  if (planCalendarId) {
    const { blocks, problem, missing } = await loadPlanBlocks(userId, planCalendarId, week);
    planProblem = problem;
    planMissing = missing;

    const categoryIdByName = new Map(
      groups
        .flatMap((group) => group.categories)
        .map((category) => [nameKey(category.name), category.id])
    );

    for (const block of blocks) {
      const categoryId = categoryIdByName.get(nameKey(block.title));
      if (!categoryId) {
        unmatchedTitles.add(block.title);
        continue;
      }
      for (const day of week.days) {
        const hours = hoursWithin(block.startAt, block.endAt, day.start, day.end);
        if (hours > 0) {
          const key = `${categoryId}:${day.date}`;
          scheduled[key] = (scheduled[key] ?? 0) + hours;
        }
      }
    }
  }

  // Hours typed into the grid, keyed the same way
  const typed: Record<string, number> = {};
  for (const plan of dayPlansResult.data) {
    typed[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }

  // Each day's plan (the hours typed), and the part still ahead
  const { plannedAhead } = combinePlans({
    categoryIds: [...categoryById.keys()],
    days: week.days,
    today: week.today,
    typed,
    actual,
  });

  // Each category's goal and the week's progress: the numbers the sidebar and the grid's
  // Week column show (the calendar view loads the same numbers with loadWeekGoals)
  const weekGoals: WeekGoals = {};
  for (const category of categoryById.values()) {
    const goal = category.id in goals ? goals[category.id] : null;
    const sumWeek = (values: Record<string, number>) =>
      week.days.reduce((sum, day) => sum + (values[`${category.id}:${day.date}`] ?? 0), 0);
    const done = sumWeek(actual);
    const ahead = sumWeek(plannedAhead);
    if (goal !== null || done > 0 || ahead > 0) {
      weekGoals[category.id] = {
        goal,
        direction: goal === null ? "at_least" : directionOf(goal, directions[category.id]),
        done,
        ahead,
      };
    }
  }

  const hasGoals = goalsResult.data.some((goal) => Number(goal.goal) > 0);
  const showCopyLastWeek = !hasGoals && (previousGoalsResult.count ?? 0) > 0;

  // Day labels in the user's time zone, e.g. "Mon" and "16"
  const weekdayLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" });
  const dayNumberLabel = new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric" });
  const fullLabel = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  const days = week.days.map((day) => ({
    date: day.date,
    weekday: weekdayLabel.format(day.start),
    dayNumber: dayNumberLabel.format(day.start),
    // e.g. "Fri, Nov 27", for the popup's day picker
    label: fullLabel.format(day.start),
    // Midnight to midnight, for the day timeline
    startMs: day.start.getTime(),
    endMs: day.end.getTime(),
  }));

  // Minutes since midnight today (null when today isn't in this week), so a popup opened
  // for today starts at the next full hour
  const todayDay = week.days.find((day) => day.date === week.today);
  const nowMinutes = todayDay ? (now - todayDay.start.getTime()) / 60_000 : null;

  return (
    <>
      {/* The Plan calendar was deleted in Google: a problem to fix, so it can't be closed */}
      {planMissing && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 bg-white px-5 py-4">
          <div className="max-w-md">
            <p className="text-sm font-medium text-stone-900">Your Plan calendar was deleted</p>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">
              It&apos;s no longer in your Google account, so planned hours can&apos;t show. Create a new one to
              keep planning.
            </p>
          </div>
          <form action={createPlanCalendar}>
            <input type="hidden" name="return_to" value={`/budget?view=week&week=${week.weekStart}`} />
            <button className={buttonClasses("primary")}>Create a new Plan calendar</button>
          </form>
        </section>
      )}

      {/* No Plan or Log calendar yet: the closeable offer to add them */}
      {!planMissing && (
        <SetupCalendarsCard
          hasPlan={Boolean(planCalendarId)}
          hasLog={Boolean(logCalendarId)}
          planCalendarName={PLAN_CALENDAR_NAME}
          returnTo={`/budget?view=week&week=${week.weekStart}`}
        />
      )}

      {planStatus === "created" && planCalendarId && (
        <p className="mt-4 text-sm text-accent">
          Created. Add blocks to {PLAN_CALENDAR_NAME} in Google Calendar, titled with a category
          name, and they&apos;ll show up here.
        </p>
      )}

      {planStatus === "needs_permission" && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Time Ledger needs permission to create its calendar. Sign out, sign back in, and approve
          the new permission on Google&apos;s screen, then try again.
        </p>
      )}

      {planProblem && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Couldn&apos;t load your Plan calendar right now, so planned hours are missing. Try
          refreshing the page.
        </p>
      )}

      {unmatchedTitles.size > 0 && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          These Plan calendar blocks don&apos;t match a category:{" "}
          <span className="font-medium">{[...unmatchedTitles].join(", ")}</span>. Rename the
          block or the category so they match.
        </p>
      )}

      {showCopyLastWeek && (
        <form
          action={copyLastWeekGoals}
          className="mt-8 flex items-center justify-between gap-4 rounded-xl border border-dashed border-stone-300 px-5 py-4"
        >
          <input type="hidden" name="week_start" value={week.weekStart} />
          <input type="hidden" name="previous_week_start" value={week.previousWeekStart} />
          <p className="text-sm text-stone-600">No goals for this week yet.</p>
          <button className={buttonClasses("secondary", "sm")}>
            Copy last week&apos;s goals
          </button>
        </form>
      )}

      <WeekGrid
        key={week.weekStart}
        weekStart={week.weekStart}
        groups={groups}
        days={days}
        today={week.today}
        goals={weekGoals}
        blocks={calendar.blocks}
        // The week's categorized events, for totals that count overlapping time once
        doneIntervals={doneEvents
          .filter((event) => event.category_id)
          .map((event) => ({
            categoryId: event.category_id!,
            startMs: Date.parse(event.start_at),
            endMs: Date.parse(event.end_at),
          }))}
        actual={actual}
        typed={typed}
        scheduled={scheduled}
        canAddBlocks={Boolean(planCalendarId) && !planMissing}
        canLog={Boolean(logCalendarId)}
        timeZone={timeZone}
        nowMinutes={nowMinutes}
      />

      {uncategorizedHours > 0 && (
        <p className="mt-6 text-sm text-stone-600">
          {formatHours(uncategorizedHours)} of events in this week still need a category.{" "}
          <Link
            href={`/inbox?week=${week.weekStart}`}
            className="font-medium text-accent hover:underline"
          >
            Sort them in the inbox
          </Link>
        </p>
      )}
    </>
  );
}