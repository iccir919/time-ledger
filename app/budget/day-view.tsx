import Link from "next/link";
import { loadCalendarData } from "@/lib/calendar-data";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { PLAN_CALENDAR_NAME } from "@/lib/plan-calendar";
import { formatHours } from "@/lib/hours";
import { doneUntil } from "@/lib/plan-math";
import { countedEnd, loadConfirmedLengths, loadToConfirm } from "@/lib/plan-confirm";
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
  const [data, dayPlansResult, goalsResult, toConfirm, confirmedLengths] = await Promise.all([
    loadCalendarData(userId, timeZone, week),
    supabase.from("daily_plans").select("category_id, planned_hours").eq("plan_date", date),
    // The week's goals, to tell limits from goals
    supabase.from("weekly_budgets").select("category_id, goal, direction").eq("week_start", week.weekStart),
    // Passed Plan blocks still to confirm, so tapping one offers Done or Didn't happen
    loadToConfirm(),
    // How long confirmed Plan blocks' logged copies are (a block done at another time counts
    // only for that)
    loadConfirmedLengths(),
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
  const onCalendar: Record<string, number> = {};
  const scheduled: Record<string, number> = {};
  // Hours of passed Plan blocks still to confirm
  const waiting: Record<string, number> = {};
  const confirmIds = new Set(toConfirm.map((block) => block.id));
  // Done time this day without a category yet, for the inbox nudge
  let uncategorizedHours = 0;
  for (const block of data.blocks) {
    if (!block.categoryId) {
      if (block.kind === "tracked") {
        uncategorizedHours += hoursInside(block.startMs, doneUntil(block.startMs, block.endMs, now), day.startMs, day.endMs);
      }
      continue;
    }
    if (block.kind === "tracked") {
      const doneEnd = doneUntil(block.startMs, block.endMs, now);
      const hours = hoursInside(block.startMs, doneEnd, day.startMs, day.endMs);
      done[block.categoryId] = (done[block.categoryId] ?? 0) + hours;
      // The part still ahead (later today, or the rest of an event under way) is on the calendar too
      scheduled[block.categoryId] =
        (scheduled[block.categoryId] ?? 0) + hoursInside(doneEnd, block.endMs, day.startMs, day.endMs);
    } else if (block.kind === "plan") {
      const hours = hoursInside(
        block.startMs,
        countedEnd(block.id, block.startMs, block.endMs, confirmedLengths),
        day.startMs,
        day.endMs
      );
      onCalendar[block.categoryId] = (onCalendar[block.categoryId] ?? 0) + hours;
      // Still ahead: a block not started yet, or the rest of one under way now
      scheduled[block.categoryId] =
        (scheduled[block.categoryId] ?? 0) + hoursInside(Math.max(block.startMs, now), block.endMs, day.startMs, day.endMs);
      // Passed and not confirmed yet
      if (confirmIds.has(block.id)) {
        waiting[block.categoryId] = (waiting[block.categoryId] ?? 0) + hours;
      }
    }
  }

  const directions: Record<string, GoalDirection> = {};
  const goalHours: Record<string, number> = {};
  for (const row of goalsResult.data) {
    directions[row.category_id] = directionOf(Number(row.goal), row.direction as GoalDirection);
    goalHours[row.category_id] = Number(row.goal);
  }

  // For limits: the week's done time up to the end of this day, to show how far over it is
  const weekStartMs = week.start.getTime();
  const usedThroughDay: Record<string, number> = {};
  for (const block of data.blocks) {
    if (block.kind === "tracked" && block.categoryId && directions[block.categoryId] === "at_most") {
      usedThroughDay[block.categoryId] =
        (usedThroughDay[block.categoryId] ?? 0) +
        hoursInside(block.startMs, doneUntil(block.startMs, block.endMs, now), weekStartMs, day.endMs);
    }
  }

  // A row per category with a plan or done time this day, in the usual category order. Today
  // and later, every weekly goal gets a row too, so it can be planned. The plan is the larger
  // of the hours typed and the category's time on the Plan calendar.
  const typed = new Map(dayPlansResult.data.map((row) => [row.category_id, Number(row.planned_hours)]));
  const planOf = (categoryId: string) => Math.max(typed.get(categoryId) ?? 0, onCalendar[categoryId] ?? 0);
  const isGoal = (categoryId: string) => directions[categoryId] === "at_least" && (goalHours[categoryId] ?? 0) > 0;
  const categories = data.groups.flatMap((group) => group.categories);
  const shown = (categoryId: string) =>
    planOf(categoryId) > 0 || (done[categoryId] ?? 0) > 0.005 || (state !== "past" && isGoal(categoryId));
  const rows: DayPlanRow[] = categories
    .filter((category) => shown(category.id))
    .map((category) => ({
      id: category.id,
      name: category.name,
      color: category.color,
      plan: planOf(category.id),
      typed: typed.get(category.id) ?? 0,
      calendar: onCalendar[category.id] ?? 0,
      done: done[category.id] ?? 0,
      scheduled: scheduled[category.id] ?? 0,
      toConfirm: waiting[category.id] ?? 0,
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
            // Categories without a goal or limit that aren't listed, for "Plan another category"
            others={categories
              .filter((category) => !shown(category.id) && !directions[category.id])
              .map((category) => ({ id: category.id, name: category.name, color: category.color }))}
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
          />
        </div>
      </div>
    </>
  );
}
