import { mergeSameCategory } from "@/lib/clock-time";

// How the app counts plans, shared by the Plan page, the dashboard and Trends so they
// always agree. Every map is keyed by "<categoryId>:<date>".
//
// The words, each with one meaning (the app uses only these):
// - Week goal: hours a week should have at least (weekly_budgets, at_least)
// - Limit: hours a week should have at most (weekly_budgets, at_most)
// - Day goal: the hours typed for a category on a day (daily_plans); daily goals total adds
//   a week's up. Never merged with calendar time: calendar time is measured against it.
// - Planned: calendar time still ahead (Plan blocks, and the rest of other calendars' events)
// - To confirm: Plan blocks that ended and haven't been answered yet
// - Done: time from tracked calendars that has already happened (events)
// - Done + planned: done plus calendar time not done yet
// - Over: done time past a limit

type Day = { date: string; start: Date; end: Date };

const keyOf = (categoryId: string, date: string) => `${categoryId}:${date}`;

// Hours per category per day from timed things (events, or plan blocks), split at midnight.
// Overlapping time in the same category counts once.
export function hoursByDay(
  items: { categoryId: string | null; startAt: string; endAt: string }[],
  days: Day[]
) {
  const total: Record<string, number> = {};
  const spans = mergeSameCategory(
    items.map((item) => ({ categoryId: item.categoryId, startMs: Date.parse(item.startAt), endMs: Date.parse(item.endAt) }))
  );
  for (const span of spans) {
    if (!span.categoryId) {
      continue;
    }
    for (const day of days) {
      const hours = Math.max(0, Math.min(span.endMs, day.end.getTime()) - Math.max(span.startMs, day.start.getTime())) / 3_600_000;
      if (hours === 0) {
        continue;
      }
      const key = keyOf(span.categoryId, day.date);
      total[key] = (total[key] ?? 0) + hours;
    }
  }
  return { total };
}

export function sumByCategory(values: Record<string, number>) {
  const sums = new Map<string, number>();
  for (const [key, hours] of Object.entries(values)) {
    const categoryId = key.slice(0, key.lastIndexOf(":"));
    sums.set(categoryId, (sums.get(categoryId) ?? 0) + hours);
  }
  return sums;
}

const QUARTER_MS = 15 * 60 * 1000;

// Where an event's done part ends: events that haven't started have none, finished ones count
// in full, and one going on now counts only the whole 15-minute steps that have passed. So the
// rest of it still reads as planned, and the numbers stay in the calendar's 15-minute steps.
export function doneUntil(startMs: number, endMs: number, now = Date.now()) {
  if (startMs >= now) {
    return startMs;
  }
  if (endMs <= now) {
    return endMs;
  }
  return startMs + Math.floor((now - startMs) / QUARTER_MS) * QUARTER_MS;
}

// Done time so far: each event cut to its done part (see doneUntil), dropping any with none.
// Works on any rows with start_at and end_at.
export function doneSoFar<T extends { start_at: string; end_at: string }>(events: T[], now = Date.now()): T[] {
  const done: T[] = [];
  for (const event of events) {
    const startMs = new Date(event.start_at).getTime();
    const untilMs = doneUntil(startMs, new Date(event.end_at).getTime(), now);
    if (untilMs > startMs) {
      done.push({ ...event, end_at: new Date(untilMs).toISOString() });
    }
  }
  return done;
}
