import { formatHours } from "@/lib/hours";
import type { DayGoalWeek, PlanRates } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

// Week rows shown, newest first
const MAX_WEEK_ROWS = 8;

const rateOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

// "Plan vs what happened": a small table, one row per week of the range (newest first).
// - Day goals done: of the hours set as day goals on finished days, how much got done (a day
//   counts up to its goal)
// - Plan blocks happened: of the planned blocks whose time passed, how much happened
// Each shows "Xh of Yh" and the percent in bold; on a phone, just the percent. On a category's
// page (category given), only that category counts. Hidden when no week has either.
export default function PlansCard({
  weeks,
  dayGoals,
  rates,
  category,
}: {
  weeks: TrendWeek[];
  dayGoals: DayGoalWeek[];
  rates: PlanRates | null;
  category?: { name: string };
}) {
  const goalsByWeek = new Map(dayGoals.map((week) => [week.weekStart, week]));
  const plansByWeek = new Map((rates?.weeks ?? []).map((week) => [week.weekStart, week]));
  const rows = [...weeks]
    .reverse()
    .slice(0, MAX_WEEK_ROWS)
    .map((week) => {
      const goals = goalsByWeek.get(week.weekStart);
      const plans = plansByWeek.get(week.weekStart);
      return {
        week,
        goals: goals && goals.set > 0 ? goals : null,
        plans: plans && plans.happened + plans.missed > 0 ? plans : null,
      };
    });
  if (rows.every((row) => !row.goals && !row.plans)) {
    return null;
  }

  // One number cell: "27.25h of 29h" (from sm up) and the percent in bold, or a dash
  const pair = (part: number, whole: number) => (
    <>
      <span className="hidden text-stone-600 sm:inline">
        {formatHours(part)} of {formatHours(whole)}
      </span>
      <span className="ml-2 inline-block w-10 font-semibold text-stone-900">{rateOf(part, whole)}%</span>
    </>
  );
  const none = <span className="text-stone-400">–</span>;

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Plan vs what happened</h2>
      <p className="mt-0.5 text-sm text-stone-500">
        How much of your day goals and planned blocks{category ? ` for ${category.name}` : ""} got done
      </p>

      <table className="mt-4 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-xs text-stone-500">
            <th className="py-1.5 text-left font-normal">
              <span className="sr-only">Week</span>
            </th>
            <th className="py-1.5 pl-2 text-right font-normal">Day goals done</th>
            <th className="py-1.5 pl-2 text-right font-normal">Plan blocks happened</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ week, goals, plans }) => (
            <tr key={week.weekStart} className="border-t border-stone-100">
              <td className={`py-2 pr-2 ${week.isCurrent ? "font-medium" : "text-stone-600"}`}>
                {week.label}
                {week.isCurrent && <span className="block text-xs font-normal text-stone-500">so far</span>}
              </td>
              <td className="py-2 pl-2 text-right">{goals ? pair(goals.done, goals.set) : none}</td>
              <td className="py-2 pl-2 text-right">{plans ? pair(plans.happened, plans.happened + plans.missed) : none}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-3 text-xs text-stone-500">
        Day goals count finished days, each up to its goal.
        {rates && rates.waiting > 0 && ` ${rates.waiting} planned blocks still to confirm in the Inbox, not counted yet.`}
      </p>
    </section>
  );
}
