import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { createClient } from "@/lib/supabase/server";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { loadDayGoalRates, loadWeekGoals } from "@/lib/trend-goals";
import { loadTrends, rangeQuery } from "@/lib/trends";
import { RANGE_COOKIE, rangeFromCookie } from "@/lib/trends-range";
import { loadWeekPlan } from "@/lib/week-plan";
import GoalsCard from "./goals-card";
import PatternsCard from "./patterns-card";
import RangePicker from "./range-picker";

type TrendsPageProps = {
  // ?range=7d | 14d | 1m, or ?range=custom&from=2026-11-01&to=2026-11-30
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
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

  // The address's range, or else the one remembered from last time
  const query = await searchParams;
  const { range, from, to } = query.range
    ? query
    : rangeFromCookie((await cookies()).get(RANGE_COOKIE)?.value);
  // The range's history
  const trends = sync?.status === "ok" ? await loadTrends(sync.timeZone, range, from, to) : null;
  // Week goals and day goals over the same weeks, and what's still planned this week
  const [goalRows, dayGoals, weekPlan] =
    sync?.status === "ok" && trends
      ? await Promise.all([
          loadWeekGoals(trends.weeks, trends.categories),
          loadDayGoalRates(trends.weeks, trends.days, trends.categories),
          loadWeekPlan(user.id, sync.timeZone),
        ])
      : [[], [], null];

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />

      <main className="mx-auto max-w-4xl px-6 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Trends</h1>
        <p className="mt-2 text-stone-600">Where your time goes, and when.</p>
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

        {trends && trends.categories.length > 0 && trends.historyDays >= MIN_HISTORY_DAYS && (
          <>
            {/* The chart card: the ranges and dates on top, the chart, then each category */}
            <div className="mt-6">
              <PatternsCard
                periodLabel={trends.periodLabel}
                days={trends.days}
                weeks={trends.weeks}
                categories={trends.categories}
                breakdownQuery={rangeQuery(trends)}
                planned={weekPlan ? { dates: weekPlan.dates, byCategory: weekPlan.aheadByCategory } : undefined}
                rangePicker={
                  <RangePicker
                    ranges={trends.ranges}
                    current={trends.range}
                    basePath="/trends"
                    from={trends.from}
                    to={trends.to}
                    dataStart={trends.dataStart}
                    today={trends.today}
                    periodLabel={trends.periodLabel}
                    showDates={false}
                  />
                }
              />
            </div>

            {/* How your goals are going: one line per goal or limit */}
            {(goalRows.length > 0 || dayGoals.length > 0) && (
              <>
                <Section label="Goals" title="How your goals are going">
                  Each goal and limit on one line: last week day by day, the weeks before against their goal, and this week so far.
                </Section>
                <div className="mt-4">
                  <GoalsCard categories={trends.categories} weeks={trends.weeks} goalRows={goalRows} dayGoals={dayGoals} />
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
// A section's small label, heading and one line about it
function Section({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <div className="mt-12">
      <p className="text-xs font-semibold tracking-wider text-stone-400 uppercase">{label}</p>
      <h2 className="mt-1 text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-stone-500">{children}</p>
    </div>
  );
}
