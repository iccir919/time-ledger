import { hoursWithin } from "@/lib/hours";

// How the app counts plans, shared by the Plan page, the dashboard and Trends so they
// always agree. Every map is keyed by "<categoryId>:<date>".
//
// The words, each with one meaning:
// - Goal: a week's target for a category (weekly_budgets)
// - Plan: hours typed for a category on a day (daily_plans)
// - Scheduled: Plan calendar blocks, which give plan hours a time. Never counted as plan.
// - Done: time from tracked calendars that has already happened (events)

type Day = { date: string; start: Date; end: Date };

const keyOf = (categoryId: string, date: string) => `${categoryId}:${date}`;

// Hours per category per day from timed things (events, or plan blocks), split at midnight
export function hoursByDay(
  items: { categoryId: string | null; startAt: string; endAt: string }[],
  days: Day[]
) {
  const total: Record<string, number> = {};
  for (const item of items) {
    if (!item.categoryId) {
      continue;
    }
    for (const day of days) {
      const hours = hoursWithin(item.startAt, item.endAt, day.start, day.end);
      if (hours === 0) {
        continue;
      }
      const key = keyOf(item.categoryId, day.date);
      total[key] = (total[key] ?? 0) + hours;
    }
  }
  return { total };
}

// Each day's plan is the hours typed for it. Calendar blocks don't change it.
// Planned ahead: later days count their whole plan; today counts what's typed minus what's
// already done; past days count none.
export function combinePlans({
  categoryIds,
  days,
  today,
  typed,
  actual,
}: {
  categoryIds: string[];
  days: { date: string }[];
  today: string;
  typed: Record<string, number>;
  actual: Record<string, number>;
}) {
  const planned: Record<string, number> = {};
  const plannedAhead: Record<string, number> = {};
  for (const categoryId of categoryIds) {
    for (const day of days) {
      const key = keyOf(categoryId, day.date);
      const plan = typed[key] ?? 0;
      if (plan === 0) {
        continue;
      }
      planned[key] = plan;

      const ahead =
        day.date > today ? plan : day.date === today ? Math.max(0, plan - (actual[key] ?? 0)) : 0;
      if (ahead > 0) {
        plannedAhead[key] = ahead;
      }
    }
  }
  return { planned, plannedAhead };
}

// Adds up a "<categoryId>:<date>" map per category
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
