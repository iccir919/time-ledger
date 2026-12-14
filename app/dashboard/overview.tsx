import Link from "next/link";
import GoalMeter, { calendarStyle, stripeOf } from "@/components/goal-meter";
import { loadCalendarData } from "@/lib/calendar-data";
import { spanHours } from "@/lib/plan-coverage";
import { loadToConfirm } from "@/lib/plan-confirm";
import { loadCalendarTime } from "@/lib/calendar-plans";
import { clockHours } from "@/lib/clock-time";
import { directionOf, kindOf, type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import { doneSoFar, doneUntil, hoursByDay, sumByCategory } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";
import DayEvents, { type DayEvent } from "./day-events";
import DayStrip, { type StripBlock } from "./day-strip";
import type { EditorSettings } from "./plan-editor";
import TodayActions from "./today-actions";
import type { Week } from "@/lib/week";

type OverviewProps = {
  userId: string;
  timeZone: string;
  week: Week;
  // The setup card is showing, so leave its steps (like choosing calendars) out of Needs attention
  setupShowing?: boolean;
};

const LEGEND_COLOR = "#78716c";

// The dashboard: a glimpse of today, the week as bars against its goals, and what needs you.
// Each card gives the headline and links to the view where the detail lives (Day, Week).
export default async function Overview({ userId, timeZone, week, setupShowing = false }: OverviewProps) {
  const supabase = await createClient();

  const [calendar, goalsResult, nextGoalsResult, eventsResult, trackedResult, dayPlansResult, toConfirm, calendarTime] = await Promise.all([
    // This week's plan blocks and tracked events, plus the categories
    loadCalendarData(userId, timeZone, week),
    supabase.from("weekly_budgets").select("category_id, goal, direction").eq("week_start", week.weekStart),
    supabase
      .from("weekly_budgets")
      .select("id", { count: "exact", head: true })
      .eq("week_start", week.nextWeekStart),
    supabase
      .from("events")
      .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
      .eq("tracked_calendars.hidden", false)
      .lt("start_at", week.end.toISOString())
      .gt("end_at", week.start.toISOString()),
    supabase.from("tracked_calendars").select("id", { count: "exact", head: true }).eq("hidden", false),
    supabase
      .from("daily_plans")
      .select("category_id, plan_date, planned_hours")
      .gte("plan_date", week.days[0].date)
      .lte("plan_date", week.days[week.days.length - 1].date),
    // Plan blocks whose time passed, waiting for Done or Didn't happen
    loadToConfirm(),
    // The week's calendar time not done yet: planned ahead, and Plan blocks to confirm
    loadCalendarTime(week),
  ]);

  for (const result of [goalsResult, eventsResult, dayPlansResult]) {
    if (result.error) {
      throw new Error(result.error.message);
    }
  }

  const categories = calendar.groups.flatMap((group) => group.categories);
  const now = Date.now();
  // Done time: events that have started, counted in full
  const events = doneSoFar(eventsResult.data ?? [], now);

  // Done hours per category per day, the day goals (typed), and the week's calendar time not
  // done yet: planned ahead, and Plan blocks to confirm. Day goals are never merged with it.
  const actual = hoursByDay(
    events.map((event) => ({ categoryId: event.category_id, startAt: event.start_at, endAt: event.end_at })),
    week.days
  ).total;
  const typed: Record<string, number> = {};
  for (const plan of dayPlansResult.data ?? []) {
    typed[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }
  const plans = typed;
  const doneByCategory = sumByCategory(actual);
  const plannedByCategory = sumByCategory(calendarTime.planned);
  const waitingByCategory = sumByCategory(calendarTime.toConfirm);
  const dayGoalsByCategory = sumByCategory(typed);
  // ahead: all calendar time not done yet (to confirm + planned); scheduled: the planned part
  const calendarOf = (categoryId: string) => {
    const waiting = waitingByCategory.get(categoryId) ?? 0;
    const scheduled = plannedByCategory.get(categoryId) ?? 0;
    return { waiting, scheduled, ahead: waiting + scheduled, dayGoals: dayGoalsByCategory.get(categoryId) ?? 0 };
  };

  // The week's total for a category, the same as the Week grid's: a past day counts what was
  // done; today and later count the bigger of the day goal and the day's calendar time (done,
  // to confirm and planned). So day goals you've set count toward the week goal.
  const weekTotalOf = (categoryId: string) =>
    week.days.reduce((sum, day) => {
      const key = `${categoryId}:${day.date}`;
      const done = actual[key] ?? 0;
      if (day.date < week.today) {
        return sum + done;
      }
      const calendarHours = done + (calendarTime.toConfirm[key] ?? 0) + (calendarTime.planned[key] ?? 0);
      return sum + Math.max(typed[key] ?? 0, calendarHours);
    }, 0);

  // This week's goals, in category order: goals first, then limits
  const goalRows = (goalsResult.data ?? [])
    .map((row) => {
      const category = categories.find((candidate) => candidate.id === row.category_id);
      if (!category) {
        return null;
      }
      const goal = Number(row.goal);
      const direction = directionOf(goal, row.direction as GoalDirection);
      return {
        ...category,
        goal,
        isLimit: direction === "at_most",
        done: doneByCategory.get(category.id) ?? 0,
        ...calendarOf(category.id),
        weekTotal: weekTotalOf(category.id),
        order: categories.indexOf(category),
      };
    })
    .filter((row) => row !== null)
    .sort((a, b) => a.order - b.order);
  const weekGroups = [
    { title: "Goals", rows: goalRows.filter((row) => !row.isLimit) },
    { title: "Limits", rows: goalRows.filter((row) => row.isLimit) },
  ].filter((group) => group.rows.length > 0);

  // Tracking only categories (and Goals or Limits with no hours set this week) that still have
  // time done or planned, so their activity shows too. Their bars share one scale: the busiest
  // of them fills the bar.
  const goalIds = new Set(goalRows.map((row) => row.id));
  const noGoalRows = categories
    .filter((category) => !goalIds.has(category.id))
    .map((category) => ({
      ...category,
      // A Goal or Limit that just has no hours this week says so
      unset: kindOf(category.kind) !== "track",
      done: doneByCategory.get(category.id) ?? 0,
      ...calendarOf(category.id),
      weekTotal: weekTotalOf(category.id),
    }))
    .filter((row) => row.done > 0.005 || row.weekTotal > 0.005);
  const noGoalScale = Math.max(0, ...noGoalRows.map((row) => row.weekTotal));
  // Goals and Limits with no week goal set this week stay apart from Tracking only categories
  const noGoalGroups = [
    { title: "No week goal set", rows: noGoalRows.filter((row) => row.unset) },
    { title: "Tracking only", rows: noGoalRows.filter((row) => !row.unset) },
  ].filter((group) => group.rows.length > 0);

  // The week's real hours, with overlapping events counted once
  const weekDone = clockHours(
    events
      .filter((event) => event.category_id)
      .map((event) => ({ startMs: Date.parse(event.start_at), endMs: Date.parse(event.end_at) })),
    week.start.getTime(),
    week.end.getTime()
  );

  // Today: each category with hours typed for today, done against that plan, and each
  // category with time today even without a plan (shown as just its hours)
  const todayDay = calendar.days.find((day) => day.date === week.today)!;

  // Today's timeline and events list: tracked events (solid up to now, outlined after) and
  // Plan calendar blocks that haven't started yet (outlined). Done time past a weekly limit is
  // striped. Also the hours on the calendar still ahead per category.
  const HOUR_MS = 3600000;
  const todayBlocks = calendar.blocks
    .filter((block) => block.endMs > todayDay.startMs && block.startMs < todayDay.endMs)
    .sort((a, b) => a.startMs - b.startMs);
  // What each limit had left when today started; today's done time uses it up in time order
  const limitLeft = new Map<string, number>();
  for (const row of goalRows.filter((goalRow) => goalRow.isLimit)) {
    const doneBeforeToday = row.done - (actual[`${row.id}:${week.today}`] ?? 0);
    limitLeft.set(row.id, Math.max(0, row.goal - doneBeforeToday));
  }
  // For editing Plan blocks and time logged in the app, from the timeline and the events list
  const editor: EditorSettings | undefined =
    calendar.hasPlanCalendar || calendar.hasLogCalendar
    ? {
        today: week.today,
        todayLabel: todayDay.label,
        groups: calendar.groups,
        timeZone,
        canPlan: calendar.hasPlanCalendar,
        canLog: calendar.hasLogCalendar,
      }
    : undefined;
  const stripBlocks: StripBlock[] = [];
  const dayEvents: DayEvent[] = [];
  const scheduledToday = new Map<string, number>();
  const confirmById = new Map(toConfirm.map((block) => [block.id, block]));
  // Hours of today's passed Plan blocks still to confirm, by category (dashed in the rows' bars)
  const waitingToday = new Map<string, number>();
  for (const block of todayBlocks) {
    const base = { id: block.id, title: block.title, color: block.color };
    const startMs = Math.max(block.startMs, todayDay.startMs);
    const endMs = Math.min(block.endMs, todayDay.endMs);
    const hours = (endMs - startMs) / HOUR_MS;
    if (block.kind === "tracked") {
      // Time logged in the app (on the Log calendar) can be edited; other calendars are read-only
      const edit = editor?.canLog ? block.draft : undefined;
      const doneEnd = Math.min(doneUntil(block.startMs, block.endMs, now), endMs);
      let isOver = false;
      if (doneEnd > startMs) {
        const doneHours = (doneEnd - startMs) / HOUR_MS;
        const left = block.categoryId ? limitLeft.get(block.categoryId) : undefined;
        if (left === undefined) {
          stripBlocks.push({ ...base, startMs, endMs: doneEnd, ahead: false, edit });
        } else {
          // Within the limit first, then the rest striped as over
          const within = Math.min(doneHours, left);
          limitLeft.set(block.categoryId!, left - within);
          const splitMs = startMs + within * HOUR_MS;
          if (within > 0) {
            stripBlocks.push({ ...base, startMs, endMs: splitMs, ahead: false, edit });
          }
          if (doneEnd > splitMs) {
            stripBlocks.push({ ...base, id: `${block.id}-over`, startMs: splitMs, endMs: doneEnd, ahead: false, over: true, edit });
            isOver = true;
          }
        }
      }
      if (endMs > doneEnd) {
        const aheadStart = Math.max(startMs, doneEnd);
        stripBlocks.push({ ...base, startMs: aheadStart, endMs, ahead: true, edit });
        // The part still ahead is on the calendar too, so the row's bar shows it outlined
        if (block.categoryId) {
          scheduledToday.set(block.categoryId, (scheduledToday.get(block.categoryId) ?? 0) + (endMs - aheadStart) / HOUR_MS);
        }
      }
      dayEvents.push({
        ...base,
        startMs: block.startMs,
        endMs: block.endMs,
        hours,
        status: block.endMs <= now ? "done" : block.startMs < now ? "now" : "later",
        over: isOver,
        edit,
      });
    } else if (endMs > now) {
      // A Plan calendar block still ahead, or under way now: drawn and counted whole until it
      // ends, since it isn't done until it's confirmed
      // Tapping it opens the edit popup
      stripBlocks.push({ ...base, startMs, endMs, ahead: true, edit: editor?.canPlan ? block.draft : undefined });
      dayEvents.push({
        ...base,
        startMs: block.startMs,
        endMs: block.endMs,
        hours,
        status: block.startMs < now ? "now" : "planned",
        plan: true,
        over: false,
        edit: editor?.canPlan ? block.draft : undefined,
      });
      if (block.categoryId) {
        scheduledToday.set(block.categoryId, (scheduledToday.get(block.categoryId) ?? 0) + hours);
      }
    } else if (confirmById.has(block.id)) {
      // A Plan block whose time passed and isn't confirmed yet: dashed, tap to confirm
      stripBlocks.push({ ...base, startMs, endMs, ahead: false, confirm: confirmById.get(block.id) });
      // Only the part not logged yet is waiting; the logged part already counts as done
      const open = spanHours(confirmById.get(block.id)!.open, todayDay.startMs, todayDay.endMs);
      if (block.categoryId) {
        waitingToday.set(block.categoryId, (waitingToday.get(block.categoryId) ?? 0) + open);
      }
      dayEvents.push({ ...base, startMs: block.startMs, endMs: block.endMs, hours, status: "confirm", plan: true, over: false });
    }
  }

  const todayRows = categories
    .filter(
      (category) =>
        (plans[`${category.id}:${week.today}`] ?? 0) > 0 ||
        (actual[`${category.id}:${week.today}`] ?? 0) > 0 ||
        (scheduledToday.get(category.id) ?? 0) > 0 ||
        (waitingToday.get(category.id) ?? 0) > 0
    )
    .map((category) => ({
      ...category,
      // The day goal (typed); calendar time is shown against it, never merged in
      plan: plans[`${category.id}:${week.today}`] ?? 0,
      done: actual[`${category.id}:${week.today}`] ?? 0,
      scheduled: scheduledToday.get(category.id) ?? 0,
      // Passed Plan blocks still to confirm (dashed in the bar)
      waiting: waitingToday.get(category.id) ?? 0,
      // What it's for decides its table: Goals, Limits or Tracking only
      kind: kindOf(category.kind),
    }));
  const doneToday = clockHours(
    calendar.blocks
      .filter((block) => block.kind === "tracked")
      .map((block) => ({ startMs: block.startMs, endMs: doneUntil(block.startMs, block.endMs, now) })),
    todayDay.startMs,
    todayDay.endMs
  );
  // Today's planned time still ahead, all categories added up (the same numbers as the rows)
  const plannedToday = todayRows.reduce((sum, row) => sum + row.scheduled, 0);

  // Needs attention: only things you can act on
  const weekStillOpen = week.days[week.days.length - 1].date >= week.today;
  const shortGoals = weekStillOpen
    ? goalRows.filter((row) => !row.isLimit && row.weekTotal < row.goal - 0.005)
    : [];
  const noTrackedCalendars = !setupShowing && (trackedResult.count ?? 0) === 0;
  const uncategorizedCount = events.filter((event) => !event.category_id).length;
  // Friday, Saturday, or Sunday (days 4 to 6, counting Monday as 0)
  const isLateInWeek = week.days.findIndex((day) => day.date === week.today) >= 4;
  const needsNextWeekGoals = isLateInWeek && (nextGoalsResult.count ?? 0) === 0;
  const nothingToDo =
    !noTrackedCalendars &&
    toConfirm.length === 0 &&
    uncategorizedCount === 0 &&
    shortGoals.length === 0 &&
    !needsNextWeekGoals &&
    !calendar.planMissing;

  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "short", day: "numeric" });
  const rangeLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const linkClass = "shrink-0 text-sm font-medium text-accent hover:underline";

  // The legend lists only what the bars below actually show (nothing is missed mid-week)
  const anyWaiting = [...goalRows, ...noGoalRows].some((row) => row.waiting > 0.005);
  const anyOnCalendar = [...goalRows, ...noGoalRows].some((row) => row.scheduled > 0.005);
  const anyOver = goalRows.some((row) => row.isLimit && row.done > row.goal + 0.005);

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
      {[
        { label: "Done", style: { background: LEGEND_COLOR }, show: true },
        { label: "To confirm", style: { border: `1.5px dashed ${LEGEND_COLOR}` }, show: anyWaiting },
        { label: "Planned", style: calendarStyle(LEGEND_COLOR), show: anyOnCalendar },
        { label: "Over a limit", style: { background: stripeOf(LEGEND_COLOR) }, show: anyOver },
      ]
        .filter((item) => item.show)
        .map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-sm" style={item.style} />
          {item.label}
        </span>
      ))}
      {goalRows.length > 0 && (
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 rounded-full bg-stone-900" />
          Goal
        </span>
      )}
    </div>
  );

  return (
    <>
      <p className="mt-1 text-stone-600">{dateLabel.format(now)}</p>

      <div className="mt-6 flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[1.4_1_26rem] flex-col gap-4">
          {/* Today: done and planned totals, the day's timeline, its events in time order, each
              category's hours (planned ones against today's plan), and Add time */}
          <section className="rounded-xl border border-stone-200 bg-white p-5">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-semibold">Today</h2>
              <Link href="/budget?view=day" className={linkClass}>
                Open Day
              </Link>
            </div>
            <p className="mt-1 text-sm tabular-nums text-stone-500">
              <span className="font-semibold text-stone-900">{formatHours(doneToday)}</span> done
              {plannedToday > 0.005 && (
                <>
                  {" "}
                  · <span className="font-semibold text-stone-900">{formatHours(plannedToday)}</span> planned
                </>
              )}
            </p>

            <div className="mt-4">
              <DayStrip blocks={stripBlocks} dayStartMs={todayDay.startMs} nowMs={now} editor={editor} />
            </div>


            {dayEvents.length > 0 && (
              <div className="mt-5">
                <h3 className="text-xs font-medium text-stone-500">Events</h3>
                <DayEvents events={dayEvents} timeZone={timeZone} editor={editor} />
              </div>
            )}


            {todayRows.length === 0 ? (
              <p className="mt-4 text-sm text-stone-500">
                No hours planned for today.{" "}
                <Link href="/budget?view=week" className="font-medium text-accent hover:underline">
                  Plan them in Week
                </Link>
              </p>
            ) : (
              // A table per kind, each row's name linking to Plan, Day
              <div className="mt-5 space-y-5">
                <TodayTable title="Goals" last="Goal" rows={todayRows.filter((row) => row.kind === "goal")} />
                <TodayTable title="Limits" last="Limit" rows={todayRows.filter((row) => row.kind === "limit")} />
                <TodayTable title="Tracking only" rows={todayRows.filter((row) => row.kind === "track")} />
              </div>
            )}

            {/* At the bottom, after seeing the day: add planned or done time */}
            <div className="mt-4">
              <TodayActions
                today={week.today}
                todayLabel={todayDay.label}
                groups={calendar.groups}
                timeZone={timeZone}
                canPlan={calendar.hasPlanCalendar}
                canLog={calendar.hasLogCalendar}
                nowMinutes={Math.round(calendar.nowMinutes ?? 0)}
              />
            </div>
          </section>

          {/* Needs attention: only things you can act on */}
          <section className="rounded-xl border border-stone-200 bg-white p-5">
            <h2 className="font-semibold">Needs attention</h2>
            <ul className="mt-3 space-y-3 text-sm">
              {noTrackedCalendars && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>No calendars are tracked yet</span>
                  <Link href="/calendars" className={linkClass}>
                    Open Calendars
                  </Link>
                </li>
              )}
              {shortGoals.map((row) => (
                <li key={row.id} className="flex items-center gap-2.5">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                  <span className="min-w-0 flex-1">
                    {row.name} <span className="text-stone-400">·</span> {formatHours(row.weekTotal)}{" "}
                    <span className="text-stone-500">of {formatHours(row.goal)} week goal</span>
                  </span>
                  <Link href="/budget?view=week" className={linkClass}>
                    Open Week
                  </Link>
                </li>
              ))}
              {/* Everything waiting in the Inbox, as one row */}
              {(toConfirm.length > 0 || uncategorizedCount > 0) && (
                <li className={shortGoals.length > 0 ? "border-t border-stone-100 pt-3" : ""}>
                  <div className="flex items-center gap-2.5">
                    <InboxIcon />
                    <span className="flex flex-1 items-center gap-1.5">
                      Inbox
                      <span className="min-w-5 rounded-full bg-stone-100 px-1.5 text-center text-xs leading-5 text-stone-600">
                        {toConfirm.length + uncategorizedCount}
                      </span>
                    </span>
                    <Link href="/inbox" className={linkClass}>
                      Open Inbox
                    </Link>
                  </div>
                  <p className="mt-0.5 pl-6 text-[13px] text-stone-500">
                    {[
                      toConfirm.length > 0 &&
                        `${toConfirm.length} planned ${toConfirm.length === 1 ? "block" : "blocks"} to confirm`,
                      uncategorizedCount > 0 &&
                        `${uncategorizedCount} ${uncategorizedCount === 1 ? "event needs" : "events need"} a category`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </li>
              )}
              {needsNextWeekGoals && (
                <li
                  className={`flex items-baseline justify-between gap-3 ${
                    shortGoals.length > 0 || toConfirm.length > 0 || uncategorizedCount > 0
                      ? "border-t border-stone-100 pt-3"
                      : ""
                  }`}
                >
                  <span>Next week has no goals yet</span>
                  <Link href={`/budget?view=week&week=${week.nextWeekStart}`} className={linkClass}>
                    Open next week
                  </Link>
                </li>
              )}
              {calendar.planMissing && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>Your Plan calendar was deleted in Google</span>
                  <Link href="/calendars" className={linkClass}>
                    Open Calendars
                  </Link>
                </li>
              )}
              {nothingToDo && <li className="text-stone-500">You&apos;re all caught up.</li>}
            </ul>
          </section>
        </div>

        {/* This week: each goal and limit as the same bar Week uses */}
        <section className="min-w-0 flex-[1_1_20rem] rounded-xl border border-stone-200 bg-white p-5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="font-semibold">This week</h2>
              <p className="mt-0.5 text-sm text-stone-500">
                {rangeLabel.format(week.start)} to {rangeLabel.format(week.days[6].start)} · {formatHours(weekDone)} done
              </p>
            </div>
            <Link href="/budget?view=week" className={linkClass}>
              Open Week
            </Link>
          </div>

          {weekGroups.length === 0 && (
            <p className="mt-4 text-sm text-stone-500">
              No goals this week.{" "}
              <Link href="/budget?view=week" className="font-medium text-accent hover:underline">
                Set goals in Week
              </Link>
            </p>
          )}
          {(weekGroups.length > 0 || noGoalRows.length > 0) && (
            <>
              <div className="mt-4">{legend}</div>
              {weekGroups.map((group) => (
                <div key={group.title} className="mt-5">
                  <h3 className="text-xs font-medium text-stone-500">{group.title}</h3>
                  <ul className="mt-3 space-y-4">
                    {group.rows.map((row) => {
                      // The same numbers as the Week grid: the week's total (done + day goals and
                      // calendar time ahead) against the goal, then done + what's ahead. A limit
                      // already past shows how far over instead.
                      const ahead = Math.max(0, row.weekTotal - row.done);
                      const over = row.isLimit ? row.done - row.goal : 0;
                      const headline =
                        over > 0.005
                          ? `${formatHours(over)} over`
                          : `${formatHours(row.weekTotal)} of ${formatHours(row.goal)}`;
                      const note = [
                        row.isLimit ? `week limit ${formatHours(row.goal)}` : null,
                        ahead > 0.005
                          ? `${formatHours(row.done)} done + ${formatHours(ahead)} ahead`
                          : `${formatHours(row.done)} done`,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        // Like the Today rows: name and numbers on one line, the bar full width under
                        // them, then the goal or limit
                        <li key={row.id} className="text-sm">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-2 font-medium">
                              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                              <span className="truncate">{row.name}</span>
                            </span>
                            <span className="shrink-0 font-medium tabular-nums">{headline}</span>
                          </div>
                          <GoalMeter
                            className="mt-2"
                            height={10}
                            headroom
                            color={row.color}
                            done={row.done}
                            ahead={row.isLimit ? 0 : Math.max(0, row.weekTotal - row.done)}
                            scheduled={row.isLimit ? 0 : Math.max(0, row.weekTotal - row.done)}
                            target={row.goal}
                            isLimit={row.isLimit}
                          />
                          <p className="mt-1.5 text-xs tabular-nums text-stone-500">{note}</p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}

              {/* Goals and Limits with no week goal set, then Tracking only: their week totals on a
                  shared scale, with no goal tick */}
              {noGoalGroups.map((group) => (
                <div key={group.title} className="mt-5">
                  <h3 className="text-xs font-medium text-stone-500">{group.title}</h3>
                  <ul className="mt-3 space-y-4">
                    {group.rows.map((row) => {
                      const ahead = Math.max(0, row.weekTotal - row.done);
                      return (
                        <li key={row.id} className="text-sm">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-2 font-medium">
                              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                              <span className="truncate">{row.name}</span>
                            </span>
                            <span className="shrink-0 font-medium tabular-nums">{formatHours(row.weekTotal)}</span>
                          </div>
                          <div
                            className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-stone-100"
                            role="img"
                            aria-label={`${formatHours(row.done)} done${
                              ahead > 0.005 ? `, ${formatHours(ahead)} ahead` : ""
                            }, no goal`}
                          >
                            <div style={{ width: `${(row.done / noGoalScale) * 100}%`, backgroundColor: row.color }} />
                            <div style={{ width: `${(ahead / noGoalScale) * 100}%`, ...calendarStyle(row.color) }} />
                          </div>
                          <p className="mt-1.5 text-xs tabular-nums text-stone-500">
                            {ahead > 0.005
                              ? `${formatHours(row.done)} done + ${formatHours(ahead)} ahead`
                              : `${formatHours(row.done)} done`}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </>
  );
}

// The Inbox row's icon in Needs attention, where goal rows have their color
function InboxIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5 shrink-0 text-stone-500" aria-hidden="true">
      <path
        d="M2 9.5v3a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3M2 9.5l1.6-6a1 1 0 0 1 1-.75h6.8a1 1 0 0 1 1 .75L14 9.5M2 9.5h3.5l1 1.5h3l1-1.5H14"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type TodayRow = {
  id: string;
  name: string;
  color: string;
  // Today's goal or limit (typed for the day), 0 when none
  plan: number;
  done: number;
  // Calendar time still ahead today, and passed Plan blocks still to confirm
  scheduled: number;
  waiting: number;
};

// One of the Today card's tables: each category's done, planned and done + planned today,
// then its day goal or limit (left out for Tracking only), with a total row. On phones only
// done + planned and the goal or limit show. Hidden when it has no rows.
function TodayTable({ title, last, rows }: { title: string; last?: string; rows: TodayRow[] }) {
  if (rows.length === 0) {
    return null;
  }
  const planned = (row: TodayRow) => row.scheduled + row.waiting;
  const sum = (pick: (row: TodayRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const show = (hours: number) => formatHours(hours);
  // Number columns have fixed widths so they sit together on the right; the name column takes the rest
  const side = "hidden w-[4.5rem] whitespace-nowrap pl-2 text-right font-normal sm:table-cell";
  const cell = "w-[4.5rem] whitespace-nowrap pl-2 text-right";

  return (
    <div>
      <h3 className="text-xs font-medium text-stone-500">{title}</h3>
      <table className="mt-1 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-[11px] text-stone-500">
            <th className="py-1.5 text-left font-normal">
              <span className="sr-only">Category</span>
            </th>
            <th className={side}>Done</th>
            <th className={side}>Planned</th>
            <th className={`${cell} w-[6.75rem] font-medium text-stone-700`}>Done + planned</th>
            {last && <th className={`${cell} font-normal`}>{last}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-stone-100 align-top">
              <td className="py-2.5 pr-2">
                <Link href="/budget?view=day" className="flex min-w-0 items-center gap-2 hover:underline">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                  <span className="truncate">{row.name}</span>
                </Link>
                {/* Done solid, to confirm dashed, planned outlined; the tick is the goal or limit */}
                <GoalMeter
                  className="mt-2 mr-6"
                  height={8}
                  color={row.color}
                  done={row.done}
                  toConfirm={last === "Limit" ? 0 : row.waiting}
                  ahead={last === "Limit" ? 0 : row.scheduled}
                  scheduled={last === "Limit" ? 0 : row.scheduled}
                  target={last && row.plan > 0.005 ? row.plan : null}
                  isLimit={last === "Limit"}
                />
              </td>
              <td className={`${side} py-2.5 text-stone-500`}>{show(row.done)}</td>
              <td className={`${side} py-2.5 text-stone-500`}>{show(planned(row))}</td>
              <td className={`${cell} py-2.5 font-semibold`}>{show(row.done + planned(row))}</td>
              {last && (
                <td className={`${cell} py-2.5`}>
                  {row.plan > 0.005 ? show(row.plan) : <span className="text-stone-300">–</span>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr className="border-t-[1.5px] border-stone-200 font-semibold">
              <td className="py-2 pr-2">Total</td>
              <td className={`${side} py-2 font-semibold`}>{show(sum((row) => row.done))}</td>
              <td className={`${side} py-2 font-semibold`}>{show(sum(planned))}</td>
              <td className={`${cell} py-2`}>{show(sum((row) => row.done + planned(row)))}</td>
              {last && <td className={`${cell} py-2`}>{show(sum((row) => row.plan))}</td>}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
