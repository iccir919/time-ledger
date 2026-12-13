import { cookies } from "next/headers";
import Link from "next/link";
import { buttonClasses } from "@/components/button";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { FOLD_COOKIE, parseFolds } from "@/lib/folds";
import { formatHours } from "@/lib/hours";
import { mergeSameCategory } from "@/lib/clock-time";
import { doneSoFar } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";
import { getWeek, type Week } from "@/lib/week";
import { loadTrackingStart } from "@/lib/tracking-start";
import { loadCalendarTime } from "@/lib/calendar-plans";
import { loadWeekPlan } from "@/lib/week-plan";
import { copyLastWeekGoals } from "./actions";
import WeekTable, { type WeekTableGoal } from "./week-table";

type WeekViewProps = {
  userId: string;
  timeZone: string;
  week: Week;
};

// Plan → Week: where goals and each day's typed hours are set. Loads the week's goals,
// typed hours and done time, plus last week's done time as a reference, then hands off
// to the table.
export default async function WeekView({ userId, timeZone, week }: WeekViewProps) {
  const supabase = await createClient();
  const previousWeek = getWeek(timeZone, week.previousWeekStart);

  const [groupsResult, goalsResult, previousGoalsResult, eventsResult, dayPlansResult, lastWeek, trackingStart, calendar] =
    await Promise.all([
      supabase
        .from("category_groups")
        .select("id, name, categories(id, name, color, kind)")
        .order("sort_order")
        .order("sort_order", { referencedTable: "categories" }),
      supabase.from("weekly_budgets").select("category_id, goal, direction").eq("week_start", week.weekStart),
      supabase
        .from("weekly_budgets")
        .select("id", { count: "exact", head: true })
        .eq("week_start", week.previousWeekStart),
      supabase
        .from("events")
        // Only events from calendars that aren't hidden
        .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
        .eq("tracked_calendars.hidden", false)
        .lt("start_at", week.end.toISOString())
        .gt("end_at", week.start.toISOString()),
      supabase
        .from("daily_plans")
        .select("category_id, plan_date, planned_hours")
        .gte("plan_date", week.days[0].date)
        .lte("plan_date", week.days[week.days.length - 1].date),
      // Last week's done time, shown under each goal as "last wk"
      loadWeekPlan(userId, timeZone, { week: previousWeek }),
      // Weeks before tracking started show as "not tracked" instead of 0h
      loadTrackingStart(timeZone),
      // Calendar time not done yet (planned ahead, and Plan blocks to confirm), measured
      // against the day goals
      loadCalendarTime(week),
    ]);

  for (const result of [groupsResult, goalsResult, previousGoalsResult, eventsResult, dayPlansResult]) {
    if (result.error) {
      throw new Error(result.error.message);
    }
  }

  const categories = (groupsResult.data ?? []).flatMap((group) => group.categories);

  if (categories.length === 0) {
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

  // This week's goals, keyed by category ID
  const goals: Record<string, WeekTableGoal> = {};
  for (const row of goalsResult.data ?? []) {
    const goal = Number(row.goal);
    goals[row.category_id] = { goal, direction: directionOf(goal, row.direction as GoalDirection) };
  }

  // Done hours per category per day, only what's happened so far. An event crossing
  // midnight is split between days, and overlapping time in the same category counts once.
  const actual: Record<string, number> = {};
  let uncategorizedHours = 0;
  const doneSpans = mergeSameCategory(
    doneSoFar(eventsResult.data ?? []).map((event) => ({
      categoryId: event.category_id,
      startMs: Date.parse(event.start_at),
      endMs: Date.parse(event.end_at),
    }))
  );
  for (const span of doneSpans) {
    for (const day of week.days) {
      const hours = Math.max(0, Math.min(span.endMs, day.end.getTime()) - Math.max(span.startMs, day.start.getTime())) / 3_600_000;
      if (hours === 0) {
        continue;
      }
      if (span.categoryId) {
        const key = `${span.categoryId}:${day.date}`;
        actual[key] = (actual[key] ?? 0) + hours;
      } else {
        uncategorizedHours += hours;
      }
    }
  }

  // Hours typed for each day, keyed the same way
  const typed: Record<string, number> = {};
  for (const plan of dayPlansResult.data ?? []) {
    typed[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }

  const hasGoals = (goalsResult.data ?? []).length > 0;
  const showCopyLastWeek = !hasGoals && (previousGoalsResult.count ?? 0) > 0;
  // A first look: no goals and no hours typed, and nothing to copy from last week
  const showHint =
    !hasGoals && !showCopyLastWeek && Object.keys(typed).length === 0 && Object.keys(calendar.planned).length === 0;
  const isTracked = (weekStart: string) => trackingStart !== null && weekStart >= trackingStart;

  // Day labels in the user's time zone, e.g. "Mon" and "30"
  const weekdayLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" });
  const dayNumberLabel = new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric" });
  const days = week.days.map((day) => ({
    date: day.date,
    weekday: weekdayLabel.format(day.start),
    dayNumber: dayNumberLabel.format(day.start),
  }));

  return (
    <>
      {showCopyLastWeek && (
        <form
          action={copyLastWeekGoals}
          className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-dashed border-stone-300 px-5 py-4"
        >
          <input type="hidden" name="week_start" value={week.weekStart} />
          <input type="hidden" name="previous_week_start" value={week.previousWeekStart} />
          <p className="text-sm text-stone-600">No goals for this week yet.</p>
          <button className={buttonClasses("secondary", "sm")}>Copy last week&apos;s goals</button>
        </form>
      )}

      {showHint && (
        <p className="mt-6 rounded-xl border border-dashed border-stone-300 px-5 py-4 text-sm text-stone-600">
          Set the hours for each Goal and Limit, then a day goal for any day. Your calendars fill in
          what&apos;s planned and done. Whether a category is a Goal, Limit or Track only is set on the{" "}
          <Link href="/categories" className="font-medium text-accent hover:underline">
            Categories
          </Link>{" "}
          page.
        </p>
      )}

      <WeekTable
        key={week.weekStart}
        weekStart={week.weekStart}
        days={days}
        today={week.today}
        categories={categories}
        goals={goals}
        lastWeekDone={lastWeek.doneByCategory}
        lastWeekTracked={isTracked(week.previousWeekStart)}
        // With nothing tracked yet, the week shows as usual (all 0h) rather than "not tracked"
        weekTracked={trackingStart === null || isTracked(week.weekStart)}
        actual={actual}
        typed={typed}
        planned={calendar.planned}
        toConfirm={calendar.toConfirm}
        folded={parseFolds((await cookies()).get(FOLD_COOKIE)?.value)}
      />

      {uncategorizedHours > 0 && (
        <p className="mt-6 text-sm text-stone-600">
          {formatHours(uncategorizedHours)} of events in this week still need a category.{" "}
          <Link href={`/inbox?week=${week.weekStart}`} className="font-medium text-accent hover:underline">
            Sort them in the inbox
          </Link>
        </p>
      )}
    </>
  );
}
