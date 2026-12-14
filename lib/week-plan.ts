import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loadCalendarTime } from "@/lib/calendar-plans";
import { doneSoFar, hoursByDay } from "@/lib/plan-math";
import { getWeek, type Week } from "@/lib/week";

export type WeekPlan = {
  // This week's days, Monday first, and today
  dates: string[];
  today: string;
  // Per category: what's still planned on each of this week's days. Today and later, a day
  // counts the bigger of its day goal and its calendar time, less what's done (the same as the
  // Week grid's total); past days count only Plan blocks still to confirm. A day limit isn't
  // planned time, so limits count calendar time only.
  aheadByCategory: Record<string, number[]>;
  // Per category: hours done this week
  doneByCategory: Record<string, number>;
};

// A week's done time and what's still planned, per category. For Trends' "Done + planned"
// (this week) and the Plan page's "last wk" (any week).
export async function loadWeekPlan(
  userId: string,
  timeZone: string,
  { week = getWeek(timeZone) }: { week?: Week } = {}
): Promise<WeekPlan> {
  const supabase = await createClient();
  const now = Date.now();

  const [groupsResult, eventsResult, plansResult, calendar] = await Promise.all([
    supabase.from("category_groups").select("categories(id, kind)"),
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
    loadCalendarTime(week),
  ]);

  for (const result of [groupsResult, eventsResult, plansResult]) {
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

  const plannedAhead: Record<string, number> = {};
  for (const source of [calendar.planned, calendar.toConfirm]) {
    for (const [key, hours] of Object.entries(source)) {
      plannedAhead[key] = (plannedAhead[key] ?? 0) + hours;
    }
  }

  // Day goals typed for the week
  const dayGoals: Record<string, number> = {};
  for (const plan of plansResult.data ?? []) {
    dayGoals[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }

  const aheadByCategory: Record<string, number[]> = {};
  const doneByCategory: Record<string, number> = {};
  for (const category of categories) {
    const ahead = week.days.map((day) => {
      const key = `${category.id}:${day.date}`;
      const calendarAhead = plannedAhead[key] ?? 0;
      if (day.date < week.today || category.kind === "limit") {
        return calendarAhead;
      }
      const done = actual[key] ?? 0;
      return Math.max(0, Math.max(dayGoals[key] ?? 0, done + calendarAhead) - done);
    });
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
