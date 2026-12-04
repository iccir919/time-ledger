import Link from "next/link";
import GoalMeter, { calendarStyle, stripeOf } from "@/components/goal-meter";
import { loadCalendarData } from "@/lib/calendar-data";
import { countedEnd, loadConfirmedLengths, loadToConfirm } from "@/lib/plan-confirm";
import { clockHours } from "@/lib/clock-time";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import { combinePlans, doneSoFar, doneUntil, hoursByDay, mergePlans, sumByCategory } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";
import DayEvents, { type DayEvent } from "./day-events";
import DayStrip, { type StripBlock } from "./day-strip";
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

  const [calendar, goalsResult, nextGoalsResult, eventsResult, trackedResult, dayPlansResult, toConfirm, confirmedLengths] = await Promise.all([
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
    // How long confirmed Plan blocks' logged copies are (a block done at another time counts
    // only for that)
    loadConfirmedLengths(),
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

  // Done hours per category per day, each day's plan (the larger of the typed hours and the
  // Plan calendar's time), and the plan still ahead, with how much of it is on the calendar
  // (like Week)
  const actual = hoursByDay(
    events.map((event) => ({ categoryId: event.category_id, startAt: event.start_at, endAt: event.end_at })),
    week.days
  ).total;
  const typed: Record<string, number> = {};
  for (const plan of dayPlansResult.data ?? []) {
    typed[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }
  const calendarHours = hoursByDay(
    calendar.blocks
      .filter((block) => block.kind === "plan")
      .map((block) => ({
        categoryId: block.categoryId,
        startAt: new Date(block.startMs).toISOString(),
        endAt: new Date(countedEnd(block.id, block.startMs, block.endMs, confirmedLengths)).toISOString(),
      })),
    week.days
  ).total;
  const plans = mergePlans(typed, calendarHours);
  const { plannedAhead } = combinePlans({
    categoryIds: categories.map((category) => category.id),
    days: week.days,
    today: week.today,
    typed: plans,
    actual,
  });
  // The part of each day's plan still ahead that's on the calendar
  const scheduledAhead: Record<string, number> = {};
  for (const [key, ahead] of Object.entries(plannedAhead)) {
    const date = key.slice(key.lastIndexOf(":") + 1);
    const onCalendar = calendarHours[key] ?? 0;
    const free = date === week.today ? Math.max(0, onCalendar - (actual[key] ?? 0)) : onCalendar;
    const hours = Math.min(ahead, free);
    if (hours > 0) {
      scheduledAhead[key] = hours;
    }
  }
  const doneByCategory = sumByCategory(actual);
  const aheadByCategory = sumByCategory(plannedAhead);
  const scheduledByCategory = sumByCategory(scheduledAhead);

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
        ahead: aheadByCategory.get(category.id) ?? 0,
        scheduled: scheduledByCategory.get(category.id) ?? 0,
        order: categories.indexOf(category),
      };
    })
    .filter((row) => row !== null)
    .sort((a, b) => a.order - b.order);
  const weekGroups = [
    { title: "Goals", rows: goalRows.filter((row) => !row.isLimit) },
    { title: "Limits", rows: goalRows.filter((row) => row.isLimit) },
  ].filter((group) => group.rows.length > 0);

  // Categories without a goal this week that still have time done or planned, so their
  // activity shows too. Their bars share one scale: the busiest of them fills the bar.
  const goalIds = new Set(goalRows.map((row) => row.id));
  const noGoalRows = categories
    .filter((category) => !goalIds.has(category.id))
    .map((category) => ({
      ...category,
      done: doneByCategory.get(category.id) ?? 0,
      ahead: aheadByCategory.get(category.id) ?? 0,
      scheduled: scheduledByCategory.get(category.id) ?? 0,
    }))
    .filter((row) => row.done > 0.005 || row.ahead > 0.005);
  const noGoalScale = Math.max(0, ...noGoalRows.map((row) => row.done + row.ahead));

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
  const limitIds = new Set(goalRows.filter((row) => row.isLimit).map((row) => row.id));
  const limitById = new Map(goalRows.filter((row) => row.isLimit).map((row) => [row.id, row]));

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
      const doneEnd = Math.min(doneUntil(block.startMs, block.endMs, now), endMs);
      let isOver = false;
      if (doneEnd > startMs) {
        const doneHours = (doneEnd - startMs) / HOUR_MS;
        const left = block.categoryId ? limitLeft.get(block.categoryId) : undefined;
        if (left === undefined) {
          stripBlocks.push({ ...base, startMs, endMs: doneEnd, ahead: false });
        } else {
          // Within the limit first, then the rest striped as over
          const within = Math.min(doneHours, left);
          limitLeft.set(block.categoryId!, left - within);
          const splitMs = startMs + within * HOUR_MS;
          if (within > 0) {
            stripBlocks.push({ ...base, startMs, endMs: splitMs, ahead: false });
          }
          if (doneEnd > splitMs) {
            stripBlocks.push({ ...base, id: `${block.id}-over`, startMs: splitMs, endMs: doneEnd, ahead: false, over: true });
            isOver = true;
          }
        }
      }
      if (endMs > doneEnd) {
        const aheadStart = Math.max(startMs, doneEnd);
        stripBlocks.push({ ...base, startMs: aheadStart, endMs, ahead: true });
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
      });
    } else if (endMs > now) {
      // A Plan calendar block still ahead, or the rest of one under way now
      const aheadStart = Math.max(startMs, now);
      // Drawn whole, from its start: it isn't done until it's confirmed, so its passed part
      // stays part of the outlined block (the bars count only the part still ahead)
      stripBlocks.push({ ...base, startMs, endMs, ahead: true });
      dayEvents.push({
        ...base,
        startMs: block.startMs,
        endMs: block.endMs,
        hours,
        status: block.startMs < now ? "now" : "planned",
        plan: true,
        over: false,
      });
      if (block.categoryId) {
        scheduledToday.set(block.categoryId, (scheduledToday.get(block.categoryId) ?? 0) + (endMs - aheadStart) / HOUR_MS);
      }
    } else if (confirmById.has(block.id)) {
      // A Plan block whose time passed and isn't confirmed yet: dashed, tap to confirm
      stripBlocks.push({ ...base, startMs, endMs, ahead: false, confirm: confirmById.get(block.id) });
      if (block.categoryId) {
        waitingToday.set(block.categoryId, (waitingToday.get(block.categoryId) ?? 0) + hours);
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
      // With time on the calendar today (ahead, or passed and still to confirm), at least done
      // plus that time, so the bar fits it. Done time alone isn't a plan.
      plan: Math.max(
        plans[`${category.id}:${week.today}`] ?? 0,
        (scheduledToday.get(category.id) ?? 0) + (waitingToday.get(category.id) ?? 0) > 0
          ? (actual[`${category.id}:${week.today}`] ?? 0) +
              (scheduledToday.get(category.id) ?? 0) +
              (waitingToday.get(category.id) ?? 0)
          : 0
      ),
      done: actual[`${category.id}:${week.today}`] ?? 0,
      scheduled: scheduledToday.get(category.id) ?? 0,
      // Passed Plan blocks still to confirm (dashed in the bar)
      waiting: waitingToday.get(category.id) ?? 0,
      isLimit: limitIds.has(category.id),
      // For a limit: the week's limit and how much of it is used so far, today included
      limit: limitById.get(category.id) ?? null,
    }));
  const doneToday = clockHours(
    calendar.blocks
      .filter((block) => block.kind === "tracked")
      .map((block) => ({ startMs: block.startMs, endMs: doneUntil(block.startMs, block.endMs, now) })),
    todayDay.startMs,
    todayDay.endMs
  );
  // The day's plan, all categories added up (the same numbers as the rows)
  const plannedToday = todayRows.reduce((sum, row) => sum + row.plan, 0);

  // Needs attention: only things you can act on
  const weekStillOpen = week.days[week.days.length - 1].date >= week.today;
  const shortGoals = weekStillOpen
    ? goalRows.filter((row) => !row.isLimit && row.done + row.ahead < row.goal - 0.005)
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
  const anyPlanned = [...goalRows, ...noGoalRows].some((row) => row.ahead - row.scheduled > 0.005);
  const anyOnCalendar = [...goalRows, ...noGoalRows].some((row) => row.scheduled > 0.005);
  const anyOver = goalRows.some((row) => row.isLimit && row.done > row.goal + 0.005);
  // A Today row: the whole row is a link to Plan, Day, with a light background on hover
  const rowLink = "-mx-2 block rounded-lg px-2 py-2 hover:bg-stone-50";

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
      {[
        { label: "Done", style: { background: LEGEND_COLOR }, show: true },
        { label: "On your calendar", style: calendarStyle(LEGEND_COLOR), show: anyOnCalendar },
        { label: "Plan", style: { background: "#d6d3d1" }, show: anyPlanned },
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
        <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-4">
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
              <DayStrip blocks={stripBlocks} dayStartMs={todayDay.startMs} nowMs={now} />
            </div>


            {dayEvents.length > 0 && (
              <div className="mt-5">
                <h3 className="text-xs font-medium text-stone-500">Events</h3>
                <DayEvents events={dayEvents} timeZone={timeZone} />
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
              // Each row links to Plan, Day
              <div className="mt-5">
                <h3 className="text-xs font-medium text-stone-500">By category</h3>
              <ul className="mt-1 space-y-1">
                {todayRows.map((row) => {
                  const past = row.done - row.plan;
                  // No plan for today (often a limit, or a category without goals): just today's
                  // hours, and for a limit past its weekly limit, how far over
                  if (row.plan === 0) {
                    const weekOver = row.limit ? row.limit.done - row.limit.goal : 0;
                    return (
                      <li key={row.id}>
                        <Link href="/budget?view=day" className={rowLink}>
                          <span className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="flex min-w-0 items-center gap-2 font-medium">
                              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                              <span className="truncate">{row.name}</span>
                            </span>
                            <span className="shrink-0 tabular-nums text-stone-500">
                              <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done
                              {weekOver > 0.005 && <> · {formatHours(weekOver)} over</>}
                              <span aria-hidden="true" className="ml-1.5 text-stone-400">›</span>
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  }
                  return (
                    <li key={row.id}>
                      <Link href="/budget?view=day" className={rowLink}>
                        <span className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2 font-medium">
                            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                            <span className="truncate">{row.name}</span>
                          </span>
                          <span className="shrink-0 tabular-nums text-stone-500">
                            <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done of{" "}
                            {formatHours(row.plan)} today
                            {row.isLimit && past > 0.005 && <> · {formatHours(past)} over</>}
                            <span aria-hidden="true" className="ml-1.5 text-stone-400">›</span>
                          </span>
                        </span>
                        {/* No tick: the bar ends at the day's plan. On the This week card a tick
                            means a goal, so it isn't used for a plan here. */}
                        <GoalMeter
                          className="mt-2"
                          color={row.color}
                          done={row.done}
                          toConfirm={Math.min(row.waiting, Math.max(0, row.plan - row.done))}
                          ahead={Math.max(0, row.plan - row.done - row.waiting)}
                          scheduled={row.scheduled}
                          target={null}
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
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
            <ul className="mt-3 space-y-2.5 text-sm">
              {noTrackedCalendars && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>No calendars are tracked yet</span>
                  <Link href="/calendars" className={linkClass}>
                    Choose calendars
                  </Link>
                </li>
              )}
              {shortGoals.map((row) => (
                <li key={row.id} className="flex items-baseline justify-between gap-3">
                  <span>
                    {row.name}: {Number((row.done + row.ahead).toFixed(2))} of {formatHours(row.goal)} planned this week
                  </span>
                  <Link href="/budget?view=week" className={linkClass}>
                    Plan week
                  </Link>
                </li>
              ))}
              {/* Plan blocks this week whose time passed, waiting for Done or Didn't happen */}
              {toConfirm.length > 0 && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>
                    {toConfirm.length} Plan {toConfirm.length === 1 ? "block" : "blocks"} to confirm
                  </span>
                  <Link href="/inbox" className={linkClass}>
                    Open Inbox
                  </Link>
                </li>
              )}
              {uncategorizedCount > 0 && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>{uncategorizedCount === 1 ? "1 event needs" : `${uncategorizedCount} events need`} a category</span>
                  <Link href={`/inbox?week=${week.weekStart}`} className={linkClass}>
                    Sort them
                  </Link>
                </li>
              )}
              {needsNextWeekGoals && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>Next week has no goals yet</span>
                  <Link href={`/budget?view=week&week=${week.nextWeekStart}`} className={linkClass}>
                    Set goals
                  </Link>
                </li>
              )}
              {calendar.planMissing && (
                <li className="flex items-baseline justify-between gap-3">
                  <span>Your Plan calendar was deleted in Google</span>
                  <Link href="/calendars" className={linkClass}>
                    Create a new one
                  </Link>
                </li>
              )}
              {nothingToDo && <li className="text-stone-500">You&apos;re all caught up.</li>}
            </ul>
          </section>
        </div>

        {/* This week: each goal and limit as the same bar Week uses */}
        <section className="min-w-0 flex-[1.4_1_26rem] rounded-xl border border-stone-200 bg-white p-5">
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
                      // Where the week lands if the plan happens (done + plan), then the goal or limit.
                      // A limit already past shows how far over instead.
                      const total = row.done + row.ahead;
                      const over = row.isLimit ? row.done - row.goal : 0;
                      const headline =
                        over > 0.005
                          ? `${formatHours(over)} over`
                          : row.ahead > 0.005
                            ? `Done + plan: ${formatHours(total)}`
                            : `${formatHours(row.done)} done`;
                      const note = [
                        `${row.isLimit ? "limit" : "goal"} ${formatHours(row.goal)}`,
                        over > 0.005 || row.ahead > 0.005 ? `${formatHours(row.done)} done` : null,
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
                            ahead={row.ahead}
                            scheduled={row.scheduled}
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

              {/* Categories without a goal: their hours, on a shared scale, with no goal tick */}
              {noGoalRows.length > 0 && (
                <div className="mt-5">
                  <h3 className="text-xs font-medium text-stone-500">No goal</h3>
                  <ul className="mt-3 space-y-4">
                    {noGoalRows.map((row) => (
                      <li key={row.id} className="text-sm">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="flex min-w-0 items-center gap-2 font-medium">
                            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                            <span className="truncate">{row.name}</span>
                          </span>
                          <span className="shrink-0 font-medium tabular-nums">
                            {row.ahead > 0.005
                              ? `Done + plan: ${formatHours(row.done + row.ahead)}`
                              : `${formatHours(row.done)} done`}
                          </span>
                        </div>
                        <div
                          className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-stone-100"
                          role="img"
                          aria-label={`${formatHours(row.done)} done${
                            row.ahead > 0.005 ? `, ${formatHours(row.ahead)} planned` : ""
                          }, no goal`}
                        >
                          <div style={{ width: `${(row.done / noGoalScale) * 100}%`, backgroundColor: row.color }} />
                          <div
                            style={{ width: `${(Math.min(row.scheduled, row.ahead) / noGoalScale) * 100}%`, ...calendarStyle(row.color) }}
                          />
                          <div
                            style={{
                              width: `${(Math.max(0, row.ahead - row.scheduled) / noGoalScale) * 100}%`,
                              backgroundColor: "#d6d3d1",
                            }}
                          />
                        </div>
                        {row.ahead > 0.005 && (
                          <p className="mt-1.5 text-xs tabular-nums text-stone-500">{formatHours(row.done)} done</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
