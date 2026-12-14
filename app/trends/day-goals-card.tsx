"use client";

import { useState, type ReactNode } from "react";
import { formatHours } from "@/lib/hours";
import type { DayGoalStat, DayStatus } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

type CategoryInfo = { id: string; name: string; color: string };

// Rows shown on a category's page, newest week first
const MAX_WEEK_ROWS = 8;

// "Day goals": a dot for each day of the week (met, partly, missed, or no goal), with the days
// met and hours on the right. A day is met when its hours reach its day goal; hours count each
// day up to its goal. Only finished days count.
// - On Trends: one week at a time (the latest finished week to start, with arrows to move),
//   a row per category
// - On a category's page (category given): a row per week, newest first
// Hidden when there are no day goals in the range.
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

  // One row: the name (a week or a category), its days met and hours, then its dots
  const row = (key: string, label: ReactNode, stat: DayGoalStat, color: string) => (
    <li key={key} className="border-t border-stone-100 py-3 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3 text-sm tabular-nums">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0">
          {stat.isLimit && <span className="text-xs text-stone-500">within </span>}
          <span className="font-semibold">
            {stat.daysMet} of {stat.days}
          </span>{" "}
          <span className="text-xs text-stone-500">
            days{stat.isLimit ? "" : ` · ${formatHours(stat.done).replace(/h$/, "")} of ${formatHours(stat.set)}`}
          </span>
        </span>
      </div>
      <Dots byDay={stat.byDay} color={color} />
    </li>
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
        <ul className="mt-3">
          {rows.map(({ week, stat }) =>
            row(
              week.weekStart,
              <>
                {week.label}
                {week.isCurrent && <span className="ml-1 text-xs text-stone-500">so far</span>}
              </>,
              stat,
              category.color
            )
          )}
        </ul>
        <Key limits={category !== undefined && stats.some((stat) => stat.isLimit)} />
      </section>
    );
  }

  // Trends: one week, a row per category
  const week = weeksWithGoals[index];
  const rows = categories
    .map((info) => ({ info, stat: stats.find((stat) => stat.weekStart === week.weekStart && stat.categoryId === info.id) }))
    .filter((entry): entry is { info: CategoryInfo; stat: DayGoalStat } => entry.stat !== undefined);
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

      <ul className="mt-2">
        {rows.map(({ info, stat }) =>
          row(
            info.id,
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: info.color }} />
              <span className="truncate font-medium">{info.name}</span>
            </span>,
            stat,
            info.color
          )
        )}
      </ul>
      <Key limits={stats.some((stat) => stat.isLimit)} />
    </section>
  );
}

const DOT = "size-4 shrink-0 rounded-full";
const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

// One dot per day, Monday to Sunday, each with its letter under it: filled when met (or within a
// limit), half filled when partly done, an empty ring when missed, striped when over a limit,
// gray when nothing was set (or the day isn't over)
export function Dots({ byDay, color }: { byDay: DayStatus[]; color: string }) {
  return (
    <div className="mt-2 flex gap-1.5" aria-hidden="true">
      {byDay.map((status, index) => (
        <span key={index} className="flex w-4 flex-col items-center gap-0.5">
          <Dot status={status} color={color} />
          <span className="text-[9px] leading-none text-stone-400">{LETTERS[index]}</span>
        </span>
      ))}
    </div>
  );
}

export function Dot({ status, color }: { status: DayStatus; color: string }) {
  if (status === "over") {
    return (
      <span
        className={`${DOT} border-[1.5px]`}
        style={{
          borderColor: color,
          background: `repeating-linear-gradient(135deg, ${color} 0 2.5px, white 2.5px 5px)`,
        }}
      />
    );
  }
  if (status === "met") {
    return <span className={DOT} style={{ backgroundColor: color }} />;
  }
  if (status === "partly") {
    return (
      <span
        className={`${DOT} border-[1.5px]`}
        style={{ borderColor: color, background: `linear-gradient(90deg, ${color} 50%, white 50%)` }}
      />
    );
  }
  if (status === "missed") {
    return <span className={`${DOT} border-[1.5px] bg-white`} style={{ borderColor: color }} />;
  }
  return <span className={`${DOT} bg-stone-200/70`} />;
}

// What the dots mean (limits add "over a limit")
export function Key({ limits = false }: { limits?: boolean }) {
  const gray = "#78716c";
  const statuses: DayStatus[] = limits ? ["met", "partly", "missed", "over", "none"] : ["met", "partly", "missed", "none"];
  const words: Record<DayStatus, string> = {
    met: limits ? "met, or within a limit" : "met",
    partly: "partly",
    missed: "missed",
    over: "over a limit",
    none: "nothing set",
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-stone-100 pt-3 text-xs text-stone-500">
      {statuses.map((status) => (
        <span key={status} className="flex items-center gap-1.5 whitespace-nowrap">
          <Dot status={status} color={gray} />
          {words[status]}
        </span>
      ))}
    </div>
  );
}
