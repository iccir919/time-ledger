"use client";

import { useState } from "react";
import { formatHours } from "@/lib/hours";
import type { DayGoalStat } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

type CategoryInfo = { id: string; name: string; color: string };

// Rows shown on a category's page, newest week first
const MAX_WEEK_ROWS = 8;

// "Day goals": how many day goals were met, in days and hours.
// - On Trends: one week at a time (the latest finished week to start, with arrows to move),
//   a row per category, and a total
// - On a category's page (category given): a row per week, newest first
// A day is met when its hours reach its day goal; hours count each day up to its goal.
// Only finished days count. Hidden when there are no day goals in the range.
export default function DayGoalsCard({
  stats,
  weeks,
  categories,
  category,
}: {
  stats: DayGoalStat[];
  weeks: TrendWeek[];
  categories: CategoryInfo[];
  category?: CategoryInfo;
}) {
  // Weeks with any day goals, oldest first
  const weeksWithGoals = weeks.filter((week) => stats.some((stat) => stat.weekStart === week.weekStart));
  // Start on the latest finished week with day goals (this week only if it's the only one)
  const finished = weeksWithGoals.filter((week) => !week.isCurrent);
  const startIndex = weeksWithGoals.indexOf(finished.at(-1) ?? weeksWithGoals.at(-1)!);
  const [picked, setIndex] = useState(startIndex);
  // Never past the weeks there are (the range can change under it)
  const index = Math.min(Math.max(picked, 0), weeksWithGoals.length - 1);

  if (weeksWithGoals.length === 0) {
    return null;
  }

  const header = (
    <>
      <h2 className="font-semibold">Day goals</h2>
      <p className="mt-0.5 text-sm text-stone-500">
        How many {category ? `${category.name} ` : ""}day goals were met. A day is met when its hours reach its goal.
      </p>
    </>
  );
  const daysCell = (stat: Pick<DayGoalStat, "days" | "daysMet">) => (
    <span className="font-semibold">
      {stat.daysMet} of {stat.days}
    </span>
  );
  const hoursCell = (stat: Pick<DayGoalStat, "set" | "done">) => (
    <span className="text-stone-600">
      {formatHours(stat.done).replace(/h$/, "")} of {formatHours(stat.set)}
    </span>
  );
  const head = (first: string) => (
    <thead>
      <tr className="text-xs text-stone-500">
        <th className="py-1.5 pr-2 text-left font-normal">
          <span className="sr-only">{first}</span>
        </th>
        <th className="py-1.5 pl-2 text-right font-normal">Days met</th>
        <th className="py-1.5 pl-2 text-right font-normal">Hours</th>
      </tr>
    </thead>
  );

  // A category's page: a row per week
  if (category) {
    const rows = [...weeksWithGoals]
      .reverse()
      .slice(0, MAX_WEEK_ROWS)
      .map((week) => ({ week, stat: stats.find((stat) => stat.weekStart === week.weekStart)! }));
    return (
      <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
        {header}
        <table className="mt-4 w-full text-sm tabular-nums">
          {head("Week")}
          <tbody>
            {rows.map(({ week, stat }) => (
              <tr key={week.weekStart} className="border-t border-stone-100">
                <td className="py-2 pr-2">
                  {week.label}
                  {week.isCurrent && <span className="ml-1 text-xs text-stone-500">so far</span>}
                </td>
                <td className="py-2 pl-2 text-right">{daysCell(stat)}</td>
                <td className="py-2 pl-2 text-right">{hoursCell(stat)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }

  // Trends: one week, a row per category, then the total
  const week = weeksWithGoals[index];
  const rows = categories
    .map((info) => ({ info, stat: stats.find((stat) => stat.weekStart === week.weekStart && stat.categoryId === info.id) }))
    .filter((row): row is { info: CategoryInfo; stat: DayGoalStat } => row.stat !== undefined);
  const total = rows.reduce(
    (sum, { stat }) => ({
      days: sum.days + stat.days,
      daysMet: sum.daysMet + stat.daysMet,
      set: sum.set + stat.set,
      done: sum.done + stat.done,
    }),
    { days: 0, daysMet: 0, set: 0, done: 0 }
  );
  const arrow = "flex size-8 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100 disabled:opacity-30";

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      {header}

      {/* Which week: arrows to move between the weeks that had day goals */}
      <div className="mt-3 flex items-center gap-1 text-sm">
        <button type="button" className={arrow} disabled={index === 0} onClick={() => setIndex(index - 1)} aria-label="Earlier week">
          ‹
        </button>
        <span className="min-w-28 text-center font-medium">
          {week.isCurrent ? "This week, so far" : `Week of ${week.label}`}
        </span>
        <button
          type="button"
          className={arrow}
          disabled={index === weeksWithGoals.length - 1}
          onClick={() => setIndex(index + 1)}
          aria-label="Later week"
        >
          ›
        </button>
      </div>

      <table className="mt-2 w-full text-sm tabular-nums">
        {head("Category")}
        <tbody>
          {rows.map(({ info, stat }) => (
            <tr key={info.id} className="border-t border-stone-100">
              <td className="py-2 pr-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: info.color }} />
                  <span className="truncate">{info.name}</span>
                </span>
              </td>
              <td className="py-2 pl-2 text-right">{daysCell(stat)}</td>
              <td className="py-2 pl-2 text-right">{hoursCell(stat)}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot>
            <tr className="border-t-[1.5px] border-stone-200 font-semibold">
              <td className="py-2 pr-2">Total</td>
              <td className="py-2 pl-2 text-right">
                {total.daysMet} of {total.days}
              </td>
              <td className="py-2 pl-2 text-right">
                {formatHours(total.done).replace(/h$/, "")} of {formatHours(total.set)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </section>
  );
}
