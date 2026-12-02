import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loadCalendarPlans } from "@/lib/calendar-plans";
import { combinePlans, doneSoFar, hoursByDay, mergePlans } from "@/lib/plan-math";
import { getWeek, type Week } from "@/lib/week";

export type WeekPlan = {
  // This week's days, Monday first, and today
  dates: string[];
  today: string;
  // Per category: hours still planned on each of this week's days (0 for past days)
  aheadByCategory: Record<string, number[]>;
  // Per category: hours done this week
  doneByCategory: Record<string, number>;
};

// A week's done and still-planned time per category. Each day's plan is the larger of the
// hours typed and the Plan calendar's blocks (mergePlans). For Trends' "Done + planned" (this week) and the
// Plan page's goals (any week).
export async function loadWeekPlan(
  userId: string,
  timeZone: string,
  { week = getWeek(timeZone) }: { week?: Week } = {}
): Promise<WeekPlan> {
  const supabase = await createClient();
  const now = Date.now();

  const [groupsResult, eventsResult, dayPlansResult, calendar] = await Promise.all([
    supabase.from("category_groups").select("categories(id)"),
    supabase
      .from("events")
      .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
      .eq("tracked_calendars.hidden", false)
      .lt("start_at", week.end.toISOString())
      .gt("end_at", week.start.toISOString()),
    supabase
      .from("daily_plans")
      .select("category_id, plan_date, planned_hours")
      .gte("plan_date", week.days[0].date)
      .lte("plan_date", week.days[week.days.length - 1].date),
    loadCalendarPlans(week),
  ]);

  for (const result of [groupsResult, eventsResult, dayPlansResult]) {
    if (result.error) {
      throw new Error(result.error.message);
    }
  }

  const categories = (groupsResult.data ?? []).flatMap((group) => group.categories);

  // Done time: only what's happened so far
  const actual = hoursByDay(
    doneSoFar(eventsResult.data ?? [], now).map((event) => ({
      categoryId: event.category_id,
      startAt: event.start_at,
      endAt: event.end_at,
    })),
    week.days
  ).total;

  const typed: Record<string, number> = {};
  for (const plan of dayPlansResult.data ?? []) {
    typed[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }

  const { plannedAhead } = combinePlans({
    categoryIds: categories.map((category) => category.id),
    days: week.days,
    today: week.today,
    typed: mergePlans(typed, calendar),
    actual,
  });

  const aheadByCategory: Record<string, number[]> = {};
  const doneByCategory: Record<string, number> = {};
  for (const category of categories) {
    const ahead = week.days.map((day) => plannedAhead[`${category.id}:${day.date}`] ?? 0);
    if (ahead.some((hours) => hours > 0)) {
      aheadByCategory[category.id] = ahead;
    }
    const done = week.days.reduce((sum, day) => sum + (actual[`${category.id}:${day.date}`] ?? 0), 0);
    if (done > 0) {
      doneByCategory[category.id] = done;
    }
  }

  return { dates: week.days.map((day) => day.date), today: week.today, aheadByCategory, doneByCategory };
}
