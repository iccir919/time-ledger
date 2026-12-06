import "server-only";
import { loadToConfirm } from "@/lib/plan-confirm";
import { loadPlanBlocks, nameKey } from "@/lib/plan-blocks";
import { doneUntil, hoursByDay } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";

// Time on the calendar that isn't done yet, per category per day ("<categoryId>:<date>"), for
// a week or a month's weeks. Day goals (the hours typed) are measured against it; it's never
// merged with them.
// - planned: still ahead. Plan blocks not started yet or under way (all of a block under way
//   until it ends), and the part of events on your other calendars that hasn't happened yet.
// - toConfirm: Plan blocks from this week that ended and haven't been answered (Done or
//   Didn't happen) yet, minus any part already covered by done time logged in the same
//   category (that part is done, so counting it here too would count it twice). Once answered
//   they leave: Done time counts as done through its copy on the Log calendar, and Didn't
//   happen counts as nothing.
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

  const [{ data: userData }, { data: settings }, { data: groups }, waitingBlocks, eventsResult] =
    await Promise.all([
      supabase.auth.getUser(),
      supabase.from("user_settings").select("plan_calendar_id").maybeSingle(),
      supabase.from("category_groups").select("categories(id, name)"),
      loadToConfirm(),
      // The part of other calendars' events still ahead counts as planned
      supabase
        .from("events")
        .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
        .eq("tracked_calendars.hidden", false)
        .lt("start_at", range.end.toISOString())
        .gt("end_at", nowIso),
    ]);

  // An event under way splits where its done part ends (done counts in whole quarter hours,
  // see doneUntil), so done + planned always adds up to the whole event
  const planned = hoursByDay(
    (eventsResult.data ?? []).map((event) => {
      const startMs = Date.parse(event.start_at);
      const splitMs = doneUntil(startMs, Date.parse(event.end_at), now);
      return {
        categoryId: event.category_id,
        startAt: startMs > now ? event.start_at : new Date(splitMs).toISOString(),
        endAt: event.end_at,
      };
    }),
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
    if (Date.parse(block.endAt) > now) {
      // Still ahead, or under way: all of it stays planned until it ends (it isn't done until
      // it's confirmed, so the part already passed doesn't drop out)
      add(planned, hoursByDay([{ categoryId, startAt: block.startAt, endAt: block.endAt }], range.days).total);
    }
  }

  // The same blocks the Inbox asks about, only their parts not logged yet
  for (const block of waitingBlocks) {
    if (!block.categoryId) {
      continue;
    }
    const spans = block.open.map((span) => ({
      categoryId: block.categoryId,
      startAt: new Date(span.startMs).toISOString(),
      endAt: new Date(span.endMs).toISOString(),
    }));
    add(toConfirm, hoursByDay(spans, range.days).total);
  }

  return { planned, toConfirm };
}
