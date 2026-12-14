import { redirect } from "next/navigation";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { createClient } from "@/lib/supabase/server";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { loadDayGoalRates, loadPlanRates, loadWeekGoals } from "@/lib/trend-goals";
import { loadTrends } from "@/lib/trends";
import { loadWeekPlan } from "@/lib/week-plan";
import CategoriesTable from "./categories-table";
import PatternsCard from "./patterns-card";
import PlansCard from "./plans-card";
import WeekGoalsCard from "./week-goals-card";
import RangePicker from "./range-picker";

type TrendsPageProps = {
  // ?range=2w | 4w | 12w | year | all (only ranges with enough history are offered)
  searchParams: Promise<{ range?: string }>;
};

// Trends need two weeks of history before the charts mean anything
const MIN_HISTORY_DAYS = 14;

export default async function TrendsPage({ searchParams }: TrendsPageProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  // Pull recent events from Google so this week is up to date. If it fails, still show the page.
  let sync: SyncResult | null = null;
  try {
    sync = await loadCalendarContext(user.id);
  } catch (error) {
    console.error("Sync failed:", error);
  }

  const { range } = await searchParams;
  // The range's history, and this week's done time (for the table's This week)
  const [trends, plan] =
    sync?.status === "ok"
      ? await Promise.all([loadTrends(sync.timeZone, range), loadWeekPlan(user.id, sync.timeZone)])
      : [null, null];
  // Day goals done, planned blocks that happened, and week goals met, over the same weeks
  const [planRates, goalRows, dayGoals] =
    sync?.status === "ok" && trends
      ? await Promise.all([
          loadPlanRates(sync.timeZone, trends.weeks),
          loadWeekGoals(trends.weeks, trends.categories),
          loadDayGoalRates(trends.weeks, trends.days, trends.categories),
        ])
      : [null, [], []];

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />

      <main className="mx-auto max-w-5xl px-6 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Trends</h1>
            <p className="mt-2 text-stone-600">Where your time goes, and when.</p>
          </div>
          {trends && trends.historyDays >= MIN_HISTORY_DAYS && (
            <RangePicker ranges={trends.ranges} current={trends.range} basePath="/trends" />
          )}
        </div>

        {sync === null && (
          <p className="mt-10 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Couldn&apos;t sync with Google Calendar right now. Try refreshing the page.
          </p>
        )}

        {sync?.status === "reconnect" && <ReconnectGoogle />}

        {sync?.status === "ok" && (!trends || trends.categories.length === 0) && (
          <p className="mt-10 text-sm text-stone-600">
            Your trends show up here once you&apos;ve tracked some time in your calendars.
          </p>
        )}

        {/* Under two weeks, the charts have nothing to compare yet */}
        {trends && trends.categories.length > 0 && trends.historyDays < MIN_HISTORY_DAYS && (
          <p className="mt-10 rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600">
            Trends start after two weeks of tracking. You have {trends.historyDays}{" "}
            {trends.historyDays === 1 ? "day" : "days"} so far, so check back in{" "}
            {MIN_HISTORY_DAYS - trends.historyDays} {MIN_HISTORY_DAYS - trends.historyDays === 1 ? "day" : "days"}.
          </p>
        )}

        {trends && plan && trends.categories.length > 0 && trends.historyDays >= MIN_HISTORY_DAYS && (
          <>
            <PatternsCard
              periodLabel={trends.periodLabel}
              days={trends.days}
              weeks={trends.weeks}
              categories={trends.categories}
            />
            {goalRows.length > 0 && <WeekGoalsCard rows={goalRows} weeks={trends.weeks} />}
            <PlansCard weeks={trends.weeks} dayGoals={dayGoals} rates={planRates} />
            <CategoriesTable categories={trends.categories} range={trends.range} thisWeekDone={plan.doneByCategory} />
          </>
        )}
      </main>
    </div>
  );
}