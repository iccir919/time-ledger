import Link from "next/link";
import { mergeSameCategory } from "@/lib/clock-time";
import { loadCalendarData } from "@/lib/calendar-data";
import { directionOf, directionOfKind, kindOf, type GoalDirection } from "@/lib/goals";
import { PLAN_CALENDAR_NAME } from "@/lib/plan-calendar";
import { formatHours } from "@/lib/hours";
import { doneUntil } from "@/lib/plan-math";
import { spanHours } from "@/lib/plan-coverage";
import { loadToConfirm } from "@/lib/plan-confirm";
import { createClient } from "@/lib/supabase/server";
import type { Week } from "@/lib/week";
import DayPlan, { type DayPlanRow } from "./day-plan";
import { planHref } from "./plan-top-bar";
import SetupCalendarsCard from "./setup-calendars-card";
import WeekCalendar from "./week-calendar";

type DayViewProps = {
  userId: string;
  timeZone: string;
  // The week the day is in (the calendar data loads a week at a time)
  week: Week;
  // The day shown, e.g. "2026-12-02"
  date: string;
};

const HOUR = 3_600_000;

// Hours of [startMs, endMs) that fall inside [fromMs, toMs)
function hoursInside(startMs: number, endMs: number, fromMs: number, toMs: number) {
  return Math.max(0, Math.min(endMs, toMs) - Math.max(startMs, fromMs)) / HOUR;
}

// Plan → Day: the day's plan per category (the larger of typed hours and Plan calendar time),
// done against it, then its timeline
// with tracked events and the Plan calendar's blocks.
export default async function DayView({ userId, timeZone, week, date }: DayViewProps) {
  const supabase = await createClient();
  const [data, dayPlansResult, goalsResult, toConfirm] = await Promise.all([
    loadCalendarData(userId, timeZone, week),
    supabase.from("daily_plans").select("category_id, planned_hours").eq("plan_date", date),
    // The week's goals, to tell limits from goals
    supabase.from("weekly_budgets").select("category_id, goal, direction").eq("week_start", week.weekStart),
    // Passed Plan blocks still to confirm, so tapping one offers Done or Didn't happen
    loadToConfirm(),
  ]);
  if (dayPlansResult.error) {
    throw new Error(dayPlansResult.error.message);
  }
  if (goalsResult.error) {
    throw new Error(goalsResult.error.message);
  }

  const day = data.days.find((candidate) => candidate.date === date) ?? data.days[0];
  const state = day.date < week.today ? "past" : day.date === week.today ? "today" : "future";
  const now = Date.now();

  // Done so far (the passed part of tracked events, in 15-minute steps), all Plan calendar time
  // this day (for the plan), and the calendar time still ahead (for the bar), per category
  const done: Record<string, number> = {};
  const scheduled: Record<string, number> = {};
  // Hours of passed Plan blocks still to confirm
  const waiting: Record<string, number> = {};
  const confirmById = new Map(toConfirm.map((block) => [block.id, block]));
    // Hours of events this day without a category yet (whole events, as the Inbox lists them)
  let uncategorizedHours = 0;
  for (const block of data.blocks) {
    if (!block.categoryId) {
      if (block.kind === "tracked") {
                uncategorizedHours += hoursInside(block.startMs, block.endMs, day.startMs, day.endMs);
      }
      continue;
    }
    if (block.kind === "plan") {
      const hours = hoursInside(block.startMs, block.endMs, day.startMs, day.endMs);
      // Still ahead: a block not started yet, or one under way (all of it until it ends: it
      // isn't done until it's confirmed)
      if (block.endMs > now) {
        scheduled[block.categoryId] = (scheduled[block.categoryId] ?? 0) + hours;
      }
      // Passed and not confirmed yet: only the part not logged yet (the logged part is done)
      const pending = confirmById.get(block.id);
      if (pending) {
        waiting[block.categoryId] = (waiting[block.categoryId] ?? 0) + spanHours(pending.open, day.startMs, day.endMs);
      }
    }
  }

  // Tracked events, with overlapping time in the same category merged so it counts once
  const trackedSpans = mergeSameCategory(
    data.blocks
      .filter((block) => block.kind === "tracked" && block.categoryId)
      .map((block) => ({ categoryId: block.categoryId ?? null, startMs: block.startMs, endMs: block.endMs }))
  );
  for (const span of trackedSpans) {
    if (!span.categoryId) {
      continue;
    }
    const doneEnd = doneUntil(span.startMs, span.endMs, now);
    done[span.categoryId] = (done[span.categoryId] ?? 0) + hoursInside(span.startMs, doneEnd, day.startMs, day.endMs);
    // The part still ahead (later today, or the rest of an event under way) is on the calendar too
    scheduled[span.categoryId] =
      (scheduled[span.categoryId] ?? 0) + hoursInside(doneEnd, span.endMs, day.startMs, day.endMs);
  }

  // What each category is for (its section), and which way its goals point: the week's goal
  // as saved if it has one, otherwise from what it's for
  const categories = data.groups.flatMap((group) => group.categories);
  const kinds = Object.fromEntries(categories.map((category) => [category.id, kindOf(category.kind)]));
  const directions: Record<string, GoalDirection> = Object.fromEntries(
    categories.map((category) => [category.id, directionOfKind(kinds[category.id])])
  );
  const goalHours: Record<string, number> = {};
  for (const row of goalsResult.data) {
    directions[row.category_id] = directionOf(Number(row.goal), row.direction as GoalDirection);
    goalHours[row.category_id] = Number(row.goal);
  }

  // For limits: the week's done time up to the end of this day, to show how far over it is
  const weekStartMs = week.start.getTime();
  const usedThroughDay: Record<string, number> = {};
  for (const span of trackedSpans) {
    if (span.categoryId && directions[span.categoryId] === "at_most") {
      usedThroughDay[span.categoryId] =
        (usedThroughDay[span.categoryId] ?? 0) +
        hoursInside(span.startMs, doneUntil(span.startMs, span.endMs, now), weekStartMs, day.endMs);
    }
  }

  // A row per category with a day goal or calendar time this day, in the usual category order.
  // Today and later, every weekly goal gets a row too, so a day goal can be set. The day goal
  // is only what was typed; calendar time is measured against it.
  const typed = new Map(dayPlansResult.data.map((row) => [row.category_id, Number(row.planned_hours)]));
  const planOf = (categoryId: string) => typed.get(categoryId) ?? 0;
  // Goals and limits get a row today and later, so a day goal or limit can be set
  const isGoal = (categoryId: string) => kinds[categoryId] === "goal";
  const isLimit = (categoryId: string) => kinds[categoryId] === "limit";
  const shown = (categoryId: string) =>
    typed.has(categoryId) ||
    (done[categoryId] ?? 0) > 0.005 ||
    (scheduled[categoryId] ?? 0) > 0.005 ||
    (waiting[categoryId] ?? 0) > 0.005 ||
    (state !== "past" && (isGoal(categoryId) || isLimit(categoryId)));
  const rows: DayPlanRow[] = categories
    .filter((category) => shown(category.id))
    .map((category) => ({
      id: category.id,
      name: category.name,
      color: category.color,
      plan: planOf(category.id),
      typed: typed.get(category.id) ?? null,
      done: done[category.id] ?? 0,
      scheduled: scheduled[category.id] ?? 0,
      toConfirm: waiting[category.id] ?? 0,
      kind: kinds[category.id],
      direction: directions[category.id] ?? "at_least",
      over:
        directions[category.id] === "at_most"
          ? Math.max(0, (usedThroughDay[category.id] ?? 0) - (goalHours[category.id] ?? 0))
          : 0,
    }));

  const nowMinutes = state === "today" ? data.nowMinutes : null;

  return (
    <>
      {data.planMissing && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your Plan calendar was deleted in Google.{" "}
          <Link href="/calendars" className="font-medium underline">
            Create a new one
          </Link>{" "}
          to keep scheduling here.
        </p>
      )}

      {/* No Plan or Log calendar yet: the closeable offer to add them */}
      {!data.planMissing && (
        <SetupCalendarsCard
          hasPlan={Boolean(data.planCalendarId)}
          hasLog={data.hasLogCalendar}
          planCalendarName={PLAN_CALENDAR_NAME}
          returnTo={`/budget?view=day&date=${day.date}`}
        />
      )}

      {data.planProblem && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Couldn&apos;t load your Plan calendar right now. Try refreshing the page.
        </p>
      )}

      {/* The plan beside the timeline on wide screens, above it on phones */}
      <div className="mt-6 flex flex-wrap items-start gap-5">
        <div className="w-full lg:w-96 lg:shrink-0">
          <DayPlan
            date={day.date}
            state={state}
            rows={rows}
            // Goals and Limits that aren't listed, for "Plan another category" (Track only
            // categories have no day goals, so they're never offered)
            others={categories
              .filter((category) => !shown(category.id) && kinds[category.id] !== "track")
              .map((category) => ({ id: category.id, name: category.name, color: category.color, kind: kinds[category.id] }))}
            weekHref={planHref("week", day.date)}
          />
          {uncategorizedHours > 0 && (
            <p className="mt-3 px-1 text-sm text-stone-600">
              {formatHours(uncategorizedHours)} of events this day still need a category.{" "}
              <Link href={`/inbox?week=${week.weekStart}`} className="font-medium text-accent hover:underline">
                Sort in the inbox
              </Link>
            </p>
          )}
        </div>
        {/* One day doesn't need the whole width */}
        <div className="min-w-0 flex-1 basis-[28rem] lg:max-w-xl">
          <WeekCalendar
            days={[day]}
            today={week.today}
            mobileDates={[day.date]}
            nowMinutes={nowMinutes}
            blocks={data.blocks}
            canAddBlocks={data.hasPlanCalendar}
            canLog={data.hasLogCalendar}
            groups={data.groups}
            timeZone={timeZone}
            addOnTop
            toConfirm={toConfirm}
        // Shows about the next 10 hours from an hour before now; scroll for the rest of the day
        scrollHeight="min(70vh, 34rem)"
          />
        </div>
      </div>
    </>
  );
}
