import Link from "next/link";
import GoalMeter, { meterLabel, stripeOf } from "@/components/goal-meter";
import { loadCalendarData } from "@/lib/calendar-data";
import { clockHours } from "@/lib/clock-time";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import { combinePlans, doneSoFar, doneUntil, hoursByDay, sumByCategory } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";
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

  const [calendar, goalsResult, nextGoalsResult, eventsResult, trackedResult, dayPlansResult] = await Promise.all([
    // This week's plan blocks and tracked events, plus the categories
    loadCalendarData(userId, timeZone, week),
    supabase.from("weekly_budgets").select("category_id, goal, direction").eq("week_start", week.weekStart),
    supabase
      .from("weekly_budgets")
      .select("id", { count: "exact", head: true })
      .eq("week_start", week.nextWeekStart),
    supabase
      .from("events")
      .select("category_id, start_at, end_at")
      .lt("start_at", week.end.toISOString())
      .gt("end_at", week.start.toISOString()),
    supabase.from("tracked_calendars").select("id", { count: "exact", head: true }),
    supabase
      .from("daily_plans")
      .select("category_id, plan_date, planned_hours")
      .gte("plan_date", week.days[0].date)
      .lte("plan_date", week.days[week.days.length - 1].date),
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

  // Done and typed hours per category per day, and the plan still ahead (like Week)
  const actual = hoursByDay(
    events.map((event) => ({ categoryId: event.category_id, startAt: event.start_at, endAt: event.end_at })),
    week.days
  ).total;
  const typed: Record<string, number> = {};
  for (const plan of dayPlansResult.data ?? []) {
    typed[`${plan.category_id}:${plan.plan_date}`] = Number(plan.planned_hours);
  }
  const { plannedAhead } = combinePlans({
    categoryIds: categories.map((category) => category.id),
    days: week.days,
    today: week.today,
    typed,
    actual,
  });
  const doneByCategory = sumByCategory(actual);
  const aheadByCategory = sumByCategory(plannedAhead);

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
        order: categories.indexOf(category),
      };
    })
    .filter((row) => row !== null)
    .sort((a, b) => a.order - b.order);
  const weekGroups = [
    { title: "Goals", rows: goalRows.filter((row) => !row.isLimit) },
    { title: "Limits", rows: goalRows.filter((row) => row.isLimit) },
  ].filter((group) => group.rows.length > 0);

  // The week's real hours, with overlapping events counted once
  const weekDone = clockHours(
    events
      .filter((event) => event.category_id)
      .map((event) => ({ startMs: Date.parse(event.start_at), endMs: Date.parse(event.end_at) })),
    week.start.getTime(),
    week.end.getTime()
  );

  // Today: each category with hours typed for today, done against that plan
  const todayDay = calendar.days.find((day) => day.date === week.today)!;
  const limitIds = new Set(goalRows.filter((row) => row.isLimit).map((row) => row.id));
  // and each limit with time today, even without a plan for the day (limits usually have none)
  const limitById = new Map(goalRows.filter((row) => row.isLimit).map((row) => [row.id, row]));
  const todayRows = categories
    .filter(
      (category) =>
        (typed[`${category.id}:${week.today}`] ?? 0) > 0 ||
        (limitById.has(category.id) && (actual[`${category.id}:${week.today}`] ?? 0) > 0)
    )
    .map((category) => ({
      ...category,
      plan: typed[`${category.id}:${week.today}`] ?? 0,
      done: actual[`${category.id}:${week.today}`] ?? 0,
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

  // The next Plan calendar block today that hasn't started
  const nextBlock = calendar.blocks
    .filter((block) => block.kind === "plan" && block.startMs >= now && block.startMs < todayDay.endMs)
    .sort((a, b) => a.startMs - b.startMs)[0];
  const timeLabel = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });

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
    uncategorizedCount === 0 &&
    shortGoals.length === 0 &&
    !needsNextWeekGoals &&
    !calendar.planMissing;

  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "short", day: "numeric" });
  const rangeLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  const linkClass = "shrink-0 text-sm font-medium text-accent hover:underline";

  // The legend lists only what the bars below actually show (nothing is missed mid-week)
  const anyPlanned = goalRows.some((row) => row.ahead > 0.005);
  const anyOver = goalRows.some((row) => row.isLimit && row.done > row.goal + 0.005);
  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
      {[
        { label: "Done", style: { background: LEGEND_COLOR }, show: true },
        { label: "Planned", style: { background: "#d6d3d1" }, show: anyPlanned },
        { label: "Over a limit", style: { background: stripeOf(LEGEND_COLOR) }, show: anyOver },
      ]
        .filter((item) => item.show)
        .map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-sm" style={item.style} />
          {item.label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-0.5 rounded-full bg-stone-900" />
        Goal
      </span>
    </div>
  );

  return (
    <>
      <p className="mt-1 text-stone-600">{dateLabel.format(now)}</p>

      <div className="mt-6 flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-4">
          {/* Today: each planned category against today's plan, and what's next */}
          <section className="rounded-xl border border-stone-200 bg-white p-5">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-semibold">Today</h2>
              <Link href="/budget?view=day" className={linkClass}>
                Open Day
              </Link>
            </div>
            <p className="mt-1 text-sm text-stone-500">{formatHours(doneToday)} done</p>

            {todayRows.length === 0 ? (
              <p className="mt-4 text-sm text-stone-500">
                No hours planned for today.{" "}
                <Link href="/budget?view=week" className="font-medium text-accent hover:underline">
                  Plan them in Week
                </Link>
              </p>
            ) : (
              <ul className="mt-4 space-y-4">
                {todayRows.map((row) => {
                  const past = row.done - row.plan;
                  // A limit without a plan for today: today's hours, against the week's limit
                  if (row.limit && row.plan === 0) {
                    return (
                      <li key={row.id}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2 font-medium">
                            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                            <span className="truncate">{row.name}</span>
                          </span>
                          <span className="shrink-0 tabular-nums text-stone-500">
                            <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> today
                          </span>
                        </div>
                      </li>
                    );
                  }
                  return (
                    <li key={row.id}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2 font-medium">
                          <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                          <span className="truncate">{row.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-stone-500">
                          <span className="font-semibold text-stone-900">{formatHours(row.done)}</span> done ·{" "}
                          {formatHours(row.plan)} planned
                          {past > 0.005 && (
                            <> · {row.isLimit ? `${formatHours(past)} over` : `+${formatHours(past)} extra`}</>
                          )}
                        </span>
                      </div>
                      <GoalMeter
                        className="mt-2"
                        color={row.color}
                        done={row.done}
                        ahead={Math.max(0, row.plan - row.done)}
                        target={row.plan}
                        isLimit={row.isLimit}
                      />
                    </li>
                  );
                })}
              </ul>
            )}

            {calendar.hasPlanCalendar && (
              <div className="mt-4 flex items-baseline justify-between gap-4 border-t border-stone-100 pt-3 text-sm">
                <span className="text-stone-500">Next up</span>
                {nextBlock ? (
                  <span className="text-right">
                    {nextBlock.title} · {timeLabel.format(nextBlock.startMs)} to {timeLabel.format(nextBlock.endMs)}
                  </span>
                ) : (
                  <span>Nothing else scheduled today</span>
                )}
              </div>
            )}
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

          {weekGroups.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">
              No goals this week.{" "}
              <Link href="/budget?view=week" className="font-medium text-accent hover:underline">
                Set goals in Week
              </Link>
            </p>
          ) : (
            <>
              <div className="mt-4">{legend}</div>
              {weekGroups.map((group) => (
                <div key={group.title} className="mt-5">
                  <h3 className="text-xs font-medium text-stone-500">{group.title}</h3>
                  <ul className="mt-3 space-y-4">
                    {group.rows.map((row) => {
                      const text = meterLabel(row.done, row.ahead, row.goal, row.isLimit);
                      return (
                        <li
                          key={row.id}
                          className="grid grid-cols-[7.5rem_minmax(0,1fr)_6.5rem] items-center gap-3 text-sm"
                        >
                          <span className="flex min-w-0 items-center gap-2 font-medium">
                            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                            <span className="truncate">{row.name}</span>
                          </span>
                          <GoalMeter
                            height={10}
                            headroom
                            color={row.color}
                            done={row.done}
                            ahead={row.ahead}
                            target={row.goal}
                            isLimit={row.isLimit}
                          />
                          <span className="text-right tabular-nums">
                            <span className="font-medium">{text.total}</span>
                            {text.note && <span className="block text-xs text-stone-500">{text.note}</span>}
                          </span>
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
