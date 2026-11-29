import { clockHours } from "@/lib/clock-time";

export type NotScheduledRow = {
  id: string;
  name: string;
  color: string;
  // The day's plan (what's typed in the Grid, or the Plan blocks if that's more)
  planned: number;
  // Done so far that day
  done: number;
  // Still to come that day on a calendar: the rest of an event in progress, later events,
  // and Plan blocks (time on two of these at once counts once)
  onCalendar: number;
  // The rest: planned, but no time blocked for it
  unscheduled: number;
};

type Block = { categoryId: string | null; kind: "tracked" | "plan"; startMs: number; endMs: number };

// For one day (today or later): each category whose plan isn't fully done or on a calendar.
// A past day has nothing left to schedule, so it gets none.
export function notScheduledRows({
  categories,
  plannedOf,
  blocks,
  dayStartMs,
  dayEndMs,
  nowMs,
}: {
  categories: { id: string; name: string; color: string }[];
  plannedOf: (categoryId: string) => number;
  blocks: Block[];
  dayStartMs: number;
  dayEndMs: number;
  nowMs: number;
}): NotScheduledRow[] {
  if (nowMs >= dayEndMs) {
    return [];
  }
  // Where "still to come" starts: now, or the start of a later day
  const from = Math.max(dayStartMs, nowMs);
  return categories
    .map((category) => {
      const planned = plannedOf(category.id);
      const own = blocks.filter((block) => block.categoryId === category.id);
      const done = clockHours(
        own.filter((block) => block.kind === "tracked"),
        dayStartMs,
        from
      );
      const onCalendar = clockHours(own, from, dayEndMs);
      return { ...category, planned, done, onCalendar, unscheduled: planned - done - onCalendar };
    })
    .filter((row) => row.planned > 0 && row.unscheduled >= 0.01);
}
