import "server-only";
import { loadPlanBlocks, nameKey } from "@/lib/plan-blocks";
import { hoursByDay } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";
import { getWeek } from "@/lib/week";

// Time on the calendar that isn't done yet, per category per day ("<categoryId>:<date>"), for
// a week or a month's weeks. Day goals (the hours typed) are measured against it; it's never
// merged with them.
// - planned: still ahead. Plan blocks not started yet or under way (all of a block under way
//   until it ends), and the part of events on your other calendars that hasn't happened yet.
// - toConfirm: Plan blocks from this week that ended and haven't been answered (Done or
//   Didn't happen) yet. Once answered they leave: Done time counts as done through its copy on
//   the Log calendar, and Didn't happen counts as nothing.
// A Plan block counts for the category whose name matches its title. Empty without a Plan
// calendar (apart from the other calendars' events), or when Google can't be reached.
export type CalendarTime = {
  planned: Record<string, number>;
  toConfirm: Record<string, number>;
};

export async function loadCalendarTime(range: {
  start: Date;
  end: Date;
  days: { date: string; start: Date; end: Date }[];
}): Promise<CalendarTime> {
  const supabase = await createClient();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const [{ data: userData }, { data: settings }, { data: groups }, { data: confirmed }, eventsResult] =
    await Promise.all([
      supabase.auth.getUser(),
      supabase.from("user_settings").select("plan_calendar_id, time_zone").maybeSingle(),
      supabase.from("category_groups").select("categories(id, name)"),
      supabase.from("plan_confirmations").select("google_event_id"),
      // The part of other calendars' events still ahead counts as planned
      supabase
        .from("events")
        .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
        .eq("tracked_calendars.hidden", false)
        .lt("start_at", range.end.toISOString())
        .gt("end_at", nowIso),
    ]);

  const planned = hoursByDay(
    (eventsResult.data ?? []).map((event) => ({
      categoryId: event.category_id,
      startAt: Date.parse(event.start_at) > now ? event.start_at : nowIso,
      endAt: event.end_at,
    })),
    range.days
  ).total;
  const toConfirm: Record<string, number> = {};

  const userId = userData.user?.id;
  const planCalendarId = settings?.plan_calendar_id;
  if (!userId || !planCalendarId) {
    return { planned, toConfirm };
  }

  const { blocks } = await loadPlanBlocks(userId, planCalendarId, range);
  const idByName = new Map(
    (groups ?? []).flatMap((group) => group.categories.map((category) => [nameKey(category.name), category.id] as const))
  );
  const answered = new Set((confirmed ?? []).map((row) => row.google_event_id));
  // The same window as the Inbox's "Did these happen?": blocks from this week
  const weekStart = getWeek(settings?.time_zone ?? "UTC").start.getTime();

  const add = (into: Record<string, number>, from: Record<string, number>) => {
    for (const [key, hours] of Object.entries(from)) {
      into[key] = (into[key] ?? 0) + hours;
    }
  };

  for (const block of blocks) {
    const categoryId = idByName.get(nameKey(block.title)) ?? null;
    if (!categoryId) {
      continue;
    }
    const startMs = Date.parse(block.startAt);
    const endMs = Date.parse(block.endAt);
    if (endMs > now) {
      // Still ahead, or under way: all of it stays planned until it ends (it isn't done until
      // it's confirmed, so the part already passed doesn't drop out)
      add(planned, hoursByDay([{ categoryId, startAt: block.startAt, endAt: block.endAt }], range.days).total);
    } else if (!answered.has(block.id) && startMs >= weekStart) {
      add(toConfirm, hoursByDay([{ categoryId, startAt: block.startAt, endAt: block.endAt }], range.days).total);
    }
  }

  return { planned, toConfirm };
}
