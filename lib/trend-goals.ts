import "server-only";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { nameKey } from "@/lib/plan-blocks";
import { coverage, spanHours, type Span } from "@/lib/plan-coverage";
import { createClient } from "@/lib/supabase/server";
import type { TrendCategory, TrendDay, TrendWeek } from "@/lib/trends";
import { getWeek } from "@/lib/week";

// Trends' "did it happen" cards: how much of the day goals and planned time happened, and
// which weeks met their goals. All use the weeks of the chosen range.

export type PlanWeek = {
  weekStart: string;
  label: string;
  isCurrent: boolean;
  happened: number;
  missed: number;
};

export type PlanCategory = { id: string; name: string; color: string; happened: number; missed: number };

export type PlanRates = {
  weeks: PlanWeek[];
  // Over the weeks shown
  categories: PlanCategory[];
  // This week's passed plans not answered yet (left out of the numbers until they are)
  waiting: number;
};

// How a passed Plan block turned out, in hours. Confirming started with the Inbox's "Did these
// happen?", so the card begins at the week of the first answer, and shows only once that's
// two or more weeks of the range (before then a percentage says little).
// - Done: all of it happened (Done copies the part not logged, so with it, all of it is done)
// - Already logged: the logged part happened, the rest was missed
// - Didn't happen: all missed
// - No answer: fully covered by logged time, it happened. Otherwise, this week it's still
//   waiting in the Inbox; in an earlier week it was never confirmed, so the logged part
//   happened and the rest was missed.
// With categoryId, only that category's plans count (for its own Trends page).
export async function loadPlanRates(
  timeZone: string,
  weeks: TrendWeek[],
  categoryId?: string
): Promise<PlanRates | null> {
  const supabase = await createClient();
  const { data: first } = await supabase
    .from("plan_confirmations")
    .select("created_at")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!first) {
    return null;
  }

  const startWeek = getWeek(timeZone, dateIn(first.created_at, timeZone)).weekStart;
  const shown = weeks.filter((week) => week.weekStart >= startWeek);
  if (shown.length < 2) {
    return null;
  }

  const from = getWeek(timeZone, shown[0].weekStart).start;
  const now = new Date();
  const currentWeekStart = getWeek(timeZone).weekStart;

  const [blocksResult, confirmationsResult, categoriesResult, eventsResult] = await Promise.all([
    supabase
      .from("plan_blocks")
      .select("google_event_id, title, start_at, end_at")
      .gte("start_at", from.toISOString())
      .lte("end_at", now.toISOString()),
    supabase.from("plan_confirmations").select("google_event_id, status, log_event_id"),
    supabase.from("categories").select("id, name, color"),
    supabase
      .from("events")
      .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
      .eq("tracked_calendars.hidden", false)
      .not("category_id", "is", null)
      .gt("end_at", from.toISOString())
      .lt("start_at", now.toISOString()),
  ]);
  if (blocksResult.error || confirmationsResult.error || categoriesResult.error || eventsResult.error) {
    console.error(
      "Could not load planned blocks for Trends:",
      blocksResult.error ?? confirmationsResult.error ?? categoriesResult.error ?? eventsResult.error
    );
    return null;
  }

  const answers = new Map(confirmationsResult.data.map((row) => [row.google_event_id, row]));
  const categoryOf = new Map(categoriesResult.data.map((category) => [nameKey(category.name), category]));
  const loggedByCategory = new Map<string, Span[]>();
  for (const event of eventsResult.data) {
    if (event.category_id) {
      const spans = loggedByCategory.get(event.category_id) ?? [];
      spans.push({ startMs: Date.parse(event.start_at), endMs: Date.parse(event.end_at) });
      loggedByCategory.set(event.category_id, spans);
    }
  }

  const byWeek = new Map(shown.map((week) => [week.weekStart, { happened: 0, missed: 0 }]));
  const byCategory = new Map<string, PlanCategory>();
  let waiting = 0;

  for (const block of blocksResult.data) {
    const weekStart = getWeek(timeZone, dateIn(block.start_at, timeZone)).weekStart;
    const week = byWeek.get(weekStart);
    if (!week) {
      continue;
    }
    const span = { startMs: Date.parse(block.start_at), endMs: Date.parse(block.end_at) };
    const length = spanHours([span]);
    const category = categoryOf.get(nameKey(block.title));
    if (categoryId && category?.id !== categoryId) {
      continue;
    }
    const parts = () => {
      const { logged, open } = coverage(span, category ? (loggedByCategory.get(category.id) ?? []) : []);
      return { logged: spanHours(logged), open: spanHours(open) };
    };

    const answer = answers.get(block.google_event_id);
    let happened = 0;
    let missed = 0;
    if (answer?.status === "skipped") {
      missed = length;
    } else if (answer?.status === "done") {
      if (answer.log_event_id) {
        happened = length;
      } else {
        const { logged, open } = parts();
        happened = logged;
        missed = open;
      }
    } else {
      const { logged, open } = parts();
      if (open > 0 && weekStart === currentWeekStart) {
        waiting++;
        continue;
      }
      happened = logged;
      missed = open;
    }

    week.happened += happened;
    week.missed += missed;
    if (category) {
      const row = byCategory.get(category.id) ?? { ...category, happened: 0, missed: 0 };
      row.happened += happened;
      row.missed += missed;
      byCategory.set(category.id, row);
    }
  }

  return {
    weeks: shown.map((week) => ({
      weekStart: week.weekStart,
      label: week.label,
      isCurrent: week.isCurrent,
      ...byWeek.get(week.weekStart)!,
    })),
    categories: [...byCategory.values()]
      .filter((row) => row.happened + row.missed > 0)
      .sort((a, b) => b.happened + b.missed - (a.happened + a.missed)),
    waiting,
  };
}

// Day goals and day limits, per category and week. For a goal: how many days had one and how
// many got there, and the hours set and done (a day counts up to its goal, so going over one
// day doesn't make up for another). For a limit: how many days had one and how many stayed
// within it. Finished days only: today isn't counted until it's over. With categoryId, only
// that one.
// How a day went against its day goal (met, partly, missed) or day limit (met is within it,
// over is past it); "none" is nothing set that day (or not finished yet)
export type DayStatus = "met" | "partly" | "missed" | "over" | "none";

export type DayGoalStat = {
  categoryId: string;
  isLimit: boolean;
  weekStart: string;
  days: number;
  daysMet: number;
  set: number;
  done: number;
  // Monday to Sunday
  byDay: DayStatus[];
};

export async function loadDayGoalRates(
  weeks: TrendWeek[],
  days: TrendDay[],
  categories: TrendCategory[],
  categoryId?: string
): Promise<DayGoalStat[]> {
  if (days.length === 0) {
    return [];
  }
  const supabase = await createClient();
  const today = days.find((day) => day.isToday)?.date ?? days[days.length - 1].date;
  const [plansResult, kindsResult] = await Promise.all([
    supabase
      .from("daily_plans")
      .select("category_id, plan_date, planned_hours")
      .gte("plan_date", days[0].date)
      .lt("plan_date", today),
    supabase.from("categories").select("id, kind"),
  ]);
  if (plansResult.error || kindsResult.error) {
    console.error("Could not load day goals for Trends:", plansResult.error ?? kindsResult.error);
    return [];
  }

  const kinds = new Map(kindsResult.data.map((row) => [row.id, row.kind]));
  const dayIndex = new Map(days.map((day, index) => [day.date, index]));
  // The week a day is in: the last week that starts on or before it
  const weekOf = (date: string) => [...weeks].reverse().find((week) => week.weekStart <= date)?.weekStart;
  const stats = new Map<string, DayGoalStat>();

  for (const plan of plansResult.data) {
    const goal = Number(plan.planned_hours);
    const kind = kinds.get(plan.category_id);
    // A goal needs hours to reach; a limit can be 0 (none allowed). Tracking only doesn't count.
    const isLimit = kind === "limit";
    if ((kind === "goal" && goal <= 0) || (kind !== "goal" && !isLimit) || (categoryId && plan.category_id !== categoryId)) {
      continue;
    }
    const index = dayIndex.get(plan.plan_date);
    const weekStart = weekOf(plan.plan_date);
    if (index === undefined || !weekStart) {
      continue;
    }
    const done = categories.find((category) => category.id === plan.category_id)?.dayHours[index] ?? 0;
    const key = `${plan.category_id}:${weekStart}`;
    const stat = stats.get(key) ?? {
      categoryId: plan.category_id,
      isLimit,
      weekStart,
      days: 0,
      daysMet: 0,
      set: 0,
      done: 0,
      byDay: Array.from({ length: 7 }, (): DayStatus => "none"),
    };
    const met = isLimit ? done <= goal + 0.005 : done >= goal - 0.005;
    stat.days++;
    stat.daysMet += met ? 1 : 0;
    // Which day of the week (both dates are plain days, so UTC math is exact)
    const weekday = Math.round((Date.parse(plan.plan_date) - Date.parse(weekStart)) / 86_400_000);
    if (weekday >= 0 && weekday < 7) {
      stat.byDay[weekday] = met ? "met" : isLimit ? "over" : done > 0.005 ? "partly" : "missed";
    }
    stat.set += goal;
    stat.done += Math.min(done, goal);
    stats.set(key, stat);
  }
  return [...stats.values()];
}

export type GoalTile = {
  goal: number;
  direction: GoalDirection;
  done: number;
  // met: reached the goal, or stayed within the limit
  met: boolean;
} | null;

export type GoalRow = {
  id: string;
  name: string;
  color: string;
  // The latest goal in the range, for the label: "Goal 25h" or "Limit 1h"
  latest: { goal: number; direction: GoalDirection };
  // One per week of the range; null where that week had no goal
  tiles: GoalTile[];
  // Finished weeks with a goal, and how many of them were met
  finished: number;
  met: number;
};

// Each category that had a goal or limit in the range, week by week, against its done hours
export async function loadWeekGoals(weeks: TrendWeek[], categories: TrendCategory[]): Promise<GoalRow[]> {
  if (weeks.length === 0) {
    return [];
  }
  const supabase = await createClient();
  const [goalsResult, categoriesResult] = await Promise.all([
    supabase
      .from("weekly_budgets")
      .select("category_id, week_start, goal, direction")
      .gte("week_start", weeks[0].weekStart)
      .lte("week_start", weeks[weeks.length - 1].weekStart),
    supabase.from("categories").select("id, name, color"),
  ]);
  if (goalsResult.error || categoriesResult.error) {
    console.error("Could not load week goals for Trends:", goalsResult.error ?? categoriesResult.error);
    return [];
  }

  const weekIndex = new Map(weeks.map((week, index) => [week.weekStart, index]));
  const rows = new Map<string, GoalRow>();
  for (const goalRow of goalsResult.data) {
    const index = weekIndex.get(goalRow.week_start);
    const category = categoriesResult.data.find((candidate) => candidate.id === goalRow.category_id);
    if (index === undefined || !category) {
      continue;
    }
    const goal = Number(goalRow.goal);
    const direction = directionOf(goal, goalRow.direction as GoalDirection);
    const done = categories.find((candidate) => candidate.id === category.id)?.weekHours[index] ?? 0;
    const met = direction === "at_most" ? done <= goal : done >= goal;

    const row = rows.get(category.id) ?? {
      ...category,
      latest: { goal, direction },
      tiles: weeks.map(() => null),
      finished: 0,
      met: 0,
    };
    row.tiles[index] = { goal, direction, done, met };
    rows.set(category.id, row);
  }

  // The latest goal names the row, and finished weeks are counted
  const order = categoriesResult.data.map((category) => category.id);
  return [...rows.values()]
    .map((row) => {
      const last = row.tiles.filter((tile) => tile !== null).at(-1)!;
      const finishedTiles = row.tiles.filter((tile, index) => tile !== null && !weeks[index].isCurrent);
      return {
        ...row,
        latest: { goal: last.goal, direction: last.direction },
        finished: finishedTiles.length,
        met: finishedTiles.filter((tile) => tile!.met).length,
      };
    })
    .sort((a, b) => {
      // Goals first, then limits, each in the categories' own order
      const limitA = a.latest.direction === "at_most" ? 1 : 0;
      const limitB = b.latest.direction === "at_most" ? 1 : 0;
      return limitA - limitB || order.indexOf(a.id) - order.indexOf(b.id);
    });
}

// "2026-12-02" for a moment, in the user's time zone
function dateIn(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso)
  );
}
