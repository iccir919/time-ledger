import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loadCalendarTime } from "@/lib/calendar-plans";
import { doneSoFar, hoursByDay } from "@/lib/plan-math";
import { getWeek, type Week } from "@/lib/week";

export type WeekPlan = {
  // This week's days, Monday first, and today
  dates: string[];
  today: string;
  // Per category: calendar time not done yet on each of this week's days (planned ahead, and
  // Plan blocks to confirm)
  aheadByCategory: Record<string, number[]>;
  // Per category: hours done this week
  doneByCategory: Record<string, number>;
};

// A week's done time and calendar time not done yet, per category. Day goals (typed hours)
// aren't planned time, so they don't count here. For Trends' "Done + planned" (this week) and
// the Plan page's "last wk" (any week).
export async function loadWeekPlan(
  userId: string,
  timeZone: string,
  { week = getWeek(timeZone) }: { week?: Week } = {}
): Promise<WeekPlan> {
  const supabase = await createClient();
  const now = Date.now();

  const [groupsResult, eventsResult, calendar] = await Promise.all([
    supabase.from("category_groups").select("categories(id)"),
    supabase
      .from("events")
      .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
      .eq("tracked_calendars.hidden", false)
      .lt("start_at", week.end.toISOString())
      .gt("end_at", week.start.toISOString()),
    loadCalendarTime(week),
  ]);

  for (const result of [groupsResult, eventsResult]) {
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
