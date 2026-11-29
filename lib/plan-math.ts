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

// Done time is what has started: events that haven't started yet are left out, and one going
// on now counts in full. Cutting it at the current minute gave odd numbers (4.38h) that matched
// nothing on the calendar, where everything is in whole steps.
// Works on any rows with start_at and end_at.
export function doneSoFar<T extends { start_at: string; end_at: string }>(events: T[], now = Date.now()): T[] {
  const nowIso = new Date(now).toISOString();
  return events.filter((event) => event.start_at < nowIso);
}
