import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { formatHours } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { loadDayGoalRates, loadWeekGoals, type GoalRow } from "@/lib/trend-goals";
import { WEEKDAYS, emptyCategory, loadTrends, rangeQuery, type TrendCategory, type TrendWeek } from "@/lib/trends";
import { RANGE_COOKIE, rangeFromCookie } from "@/lib/trends-range";
import PatternsCard from "../patterns-card";
import DayGoalsCard from "../day-goals-card";
import RangePicker from "../range-picker";

type CategoryTrendsProps = {
  params: Promise<{ categoryId: string }>;
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
};

// One category up close: four numbers, each week against its goal, how many of its day goals
// were met, when the time happens, and what it was spent on
export default async function CategoryTrendsPage({ params, searchParams }: CategoryTrendsProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const { categoryId } = await params;
  // The address's range, or else the one remembered from last time
  const query = await searchParams;
  const { range, from, to } = query.range
    ? query
    : rangeFromCookie((await cookies()).get(RANGE_COOKIE)?.value);

  let sync: SyncResult | null = null;
  try {
    sync = await loadCalendarContext(user.id);
  } catch (error) {
    console.error("Sync failed:", error);
  }

  const trends = sync?.status === "ok" ? await loadTrends(sync.timeZone, range, from, to) : null;
  // The category, from this range's data; one with no time in the range still opens, with zeros
  // (so switching to a short range doesn't land on "not found")
  let category = trends?.categories.find((candidate) => candidate.id === categoryId);
  if (trends && !category && categoryId !== "uncategorized") {
    const { data: info } = await supabase.from("categories").select("id, name, color").eq("id", categoryId).maybeSingle();
    if (info) {
      category = emptyCategory(info, trends.days.length, trends.weeks.length);
    }
  }

  // Its week goals, and how many of its day goals were met
  const [goalRows, dayGoals] =
    sync?.status === "ok" && trends && category
      ? await Promise.all([
          loadWeekGoals(trends.weeks, trends.categories),
          loadDayGoalRates(trends.weeks, trends.days, trends.categories, category.id),
        ])
      : [[], []];
  const goalRow = goalRows.find((row) => row.id === categoryId) ?? null;

  // Synced fine but this category doesn't exist
  if (sync?.status === "ok" && !category) {
    notFound();
  }

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />

      <main className="mx-auto max-w-5xl px-6 py-12">
        <Link href={`/trends${trends ? `?${rangeQuery(trends)}` : ""}`} className="text-sm text-stone-500 hover:text-stone-900">
          &larr; Trends
        </Link>

        {sync === null && (
          <p className="mt-10 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Couldn&apos;t sync with Google Calendar right now. Try refreshing the page.
          </p>
        )}

        {sync?.status === "reconnect" && <ReconnectGoogle />}

        {trends && category && (
          <>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
                  <span className="size-4 rounded-full" style={{ backgroundColor: category.color }} />
                  {category.name}
                </h1>
                <p className="mt-2 text-stone-600">
                  {formatHours(category.total)} from {trends.periodLabel}, {Math.round(category.share * 100)}% of your
                  tracked time
                </p>
              </div>
            </div>
            <div className="mt-6">
              <RangePicker
                ranges={trends.ranges}
                current={trends.range}
                basePath={`/trends/${category.id}`}
                from={trends.from}
                to={trends.to}
                dataStart={trends.dataStart}
                today={trends.today}
                periodLabel={trends.periodLabel}
              />
            </div>

            <Stats category={category} weeks={trends.weeks} goalRow={goalRow} />
            <WeekGoals category={category} weeks={trends.weeks} goalRow={goalRow} />
            <DayGoalsCard key={rangeQuery(trends)} stats={dayGoals} weeks={trends.weeks} categories={[category]} category={category} />
            <PatternsCard
              periodLabel={trends.periodLabel}
              days={trends.days}
              weeks={trends.weeks}
              categories={[category]}
            />
            <TopEvents category={category} />
          </>
        )}
      </main>
    </div>
  );
}

// Four numbers up top: this week so far, an average week, week goals met, the busiest weekday
function Stats({ category, weeks, goalRow }: { category: TrendCategory; weeks: TrendWeek[]; goalRow: GoalRow | null }) {
  const current = weeks.findIndex((week) => week.isCurrent);
  const thisWeek = current >= 0 ? category.weekHours[current] : null;
  const busiest = category.weekdayAverage.reduce<number | null>(
    (best, value, index) => (value !== null && (best === null || value > (category.weekdayAverage[best] ?? 0)) ? index : best),
    null
  );
  const isLimit = goalRow?.latest.direction === "at_most";
  const stats = [
    { value: thisWeek === null ? "–" : formatHours(thisWeek), label: "this week so far" },
    { value: formatHours(category.weeklyAverage), label: "a week on average" },
    {
      value: goalRow && goalRow.finished > 0 ? `${goalRow.met} of ${goalRow.finished}` : "–",
      label: isLimit ? "weeks within the limit" : "week goals met",
    },
    {
      value: busiest === null || (category.weekdayAverage[busiest] ?? 0) < 0.005 ? "–" : WEEKDAYS[busiest],
      label: "busiest weekday",
    },
  ];
  return (
    <section className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-stone-200 bg-white p-5 sm:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label}>
          <p className="text-xl font-semibold tabular-nums">{stat.value}</p>
          <p className="mt-0.5 text-xs text-stone-500">{stat.label}</p>
        </div>
      ))}
    </section>
  );
}

// How many weeks the week chart shows at most (the latest)
const MAX_GOAL_WEEKS = 12;

// Each week against its own goal, as a glass: the goal is an outlined column at its height, and
// the hours done fill it from the bottom. A full glass is a met goal; past a goal, the fill
// rises above the glass. For a limit, the part past it is striped. A week with no goal is just
// its hours, with a dashed outline. Labels read "28.25h / 30h".
function WeekGoals({ category, weeks, goalRow }: { category: TrendCategory; weeks: TrendWeek[]; goalRow: GoalRow | null }) {
  const start = Math.max(0, weeks.length - MAX_GOAL_WEEKS);
  const columns = weeks.slice(start).map((week, offset) => {
    const tile = goalRow?.tiles[start + offset] ?? null;
    return { week, done: category.weekHours[start + offset] ?? 0, tile };
  });
  const top = Math.max(0.25, ...columns.map((column) => Math.max(column.done, column.tile?.goal ?? 0)));
  const HEIGHT = 140;
  const px = (hours: number) => (hours / top) * HEIGHT;

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Each week vs its goal</h2>
      <p className="mt-0.5 text-sm text-stone-500">
        The outline is that week&apos;s {goalRow?.latest.direction === "at_most" ? "limit" : "goal"}; the fill is the hours done
      </p>
      <div className="mt-4 flex items-end gap-2 sm:gap-3" style={{ height: HEIGHT + 4 }}>
        {columns.map(({ week, done, tile }) => {
          const goal = tile?.goal ?? null;
          const isLimit = tile?.direction === "at_most";
          const inside = goal === null ? done : Math.min(done, goal);
          const above = goal === null ? 0 : Math.max(0, done - goal);
          return (
            <div
              key={week.weekStart}
              className="flex min-w-0 flex-1 flex-col justify-end"
              style={{ height: HEIGHT + 4, opacity: week.isCurrent ? 0.6 : 1 }}
              title={`${week.label}: ${formatHours(done)} done${goal === null ? "" : ` of ${formatHours(goal)}`}`}
            >
              {above > 0.005 && (
                <div
                  className="rounded-t-[4px]"
                  style={{
                    height: px(above),
                    backgroundColor: isLimit ? undefined : category.color,
                    backgroundImage: isLimit
                      ? `repeating-linear-gradient(135deg, ${category.color} 0 4px, ${category.color}55 4px 8px)`
                      : undefined,
                  }}
                />
              )}
              <div
                className={`box-border flex flex-col justify-end overflow-hidden ${above > 0.005 ? "rounded-b-[5px]" : "rounded-[5px]"}`}
                style={{
                  height: Math.max(px(goal ?? done), 2),
                  border: goal === null ? "1.5px dashed #d6d3d1" : `1.5px solid ${category.color}`,
                }}
              >
                <div style={{ height: goal === null ? "100%" : `${(inside / (goal || 1)) * 100}%`, backgroundColor: category.color }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2 sm:gap-3">
        {columns.map(({ week, done, tile }) => (
          <div key={week.weekStart} className="min-w-0 flex-1 text-center text-[11px] leading-tight text-stone-500">
            <span className="block truncate tabular-nums text-stone-700">
              {formatHours(done)}
              {tile ? ` / ${formatHours(tile.goal)}` : ""}
            </span>
            <span className="block truncate">{week.isCurrent ? "This week" : week.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TopEvents({ category }: { category: TrendCategory }) {
  const topHours = category.topTitles[0]?.hours ?? 0;

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">What it&apos;s spent on</h2>
      {category.topTitles.length === 0 ? (
        <p className="mt-4 text-sm text-stone-500">No tracked events yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {category.topTitles.map((entry) => (
            <li key={entry.title} className="text-sm">
              <div className="flex justify-between gap-4">
                <span className="truncate text-stone-700">{entry.title}</span>
                <span className="shrink-0 tabular-nums text-stone-500">{formatHours(entry.hours)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-stone-100">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(entry.hours / topHours) * 100}%`, backgroundColor: category.color }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {category.id === "uncategorized" && (
        <p className="mt-4 text-sm text-stone-600">
          Give these a category in the{" "}
          <Link href="/inbox" className="font-medium text-accent hover:underline">
            Inbox
          </Link>
          .
        </p>
      )}
    </section>
  );
}