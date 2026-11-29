"use client";

import Link from "next/link";
import { useState } from "react";
import GoalBar from "@/components/goal-bar";
import GoalStatusLabel from "@/components/goal-status-label";
import { directionOf, goalStatus, type GoalStatus } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import type { WeekGoal, WeekGoals } from "@/lib/week-goals";
import CalendarSidebar, { type ColoredCategoryGroup, type SidebarGoalsData } from "./calendar-sidebar";
import { useHiddenCategories } from "./use-hidden-categories";

export type MonthGridWeek = {
  weekStart: string;
  // e.g. "Nov 23"
  label: string;
  isCurrent: boolean;
  // The whole week is before today
  isPast: boolean;
  goals: WeekGoals;
};

type MonthGridProps = {
  groups: ColoredCategoryGroup[];
  weeks: MonthGridWeek[];
  // Every day the month's weeks cover, for the popup's day picker
  days: { date: string; label: string }[];
  monthKey: string;
  today: string;
  timeZone: string;
  sidebarGoals: SidebarGoalsData;

};

// 2.25 -> "2.25"
const num = (hours: number) => String(Number(hours.toFixed(2)));

const EMPTY: WeekGoal = { goal: null, direction: "at_least", done: 0, ahead: 0 };

// How a week went for one category, in a few words. A finished week says "short" rather
// than "to go"; this week and later weeks say what's left, counting what's planned.
function statusFor(entry: WeekGoal, isPast: boolean): GoalStatus | null {
  const { goal, direction, done, ahead } = entry;
  if (goal === null) {
    return null;
  }
  if (isPast && direction === "at_least" && done < goal) {
    return { text: `${formatHours(goal - done)} short`, tone: "quiet" };
  }
  return goalStatus(goal, done, isPast ? 0 : ahead, direction);
}

// Plan → Grid → Month: one row per category, one column per week of the month. Each cell
// compares that week to that week's own goal. Clicking a week shows it in the card on top
// (like picking a day in Week view); the card's link opens that week.
export default function MonthGrid({
  groups,
  weeks,
  days,
  monthKey,
  today,
  timeZone,
  sidebarGoals,
}: MonthGridProps) {
  const { hidden, toggle } = useHiddenCategories();
  const shownGroups = groups
    .map((group) => ({ ...group, categories: group.categories.filter((category) => !hidden.has(category.id)) }))
    .filter((group) => group.categories.length > 0);

  // The week in the card on top: this week, or the month's first
  const [pickedStart, setPickedStart] = useState(() => (weeks.find((week) => week.isCurrent) ?? weeks[0]).weekStart);
  const picked = weeks.find((week) => week.weekStart === pickedStart) ?? weeks[0];
  const currentWeek = weeks.find((week) => week.isCurrent);

  const columns = `minmax(7rem,10rem) repeat(${weeks.length},minmax(6.5rem,1fr))`;

  function cell(category: { id: string; name: string; color: string }, week: MonthGridWeek) {
    const entry = week.goals[category.id] ?? EMPTY;
    const { goal, direction, done, ahead } = entry;
    const isFuture = !week.isPast && !week.isCurrent;
    const status = isFuture ? null : statusFor(entry, week.isPast);
    const when = week.isCurrent ? "this week" : `the week of ${week.label}`;
    const details =
      `${category.name}, ${when}: ${num(done)}h done` +
      (goal !== null ? ` of ${formatHours(goal)}${direction === "at_most" ? " max" : ""}` : ", no goal") +
      (!week.isPast && ahead > 0 ? `, ${num(ahead)}h planned` : "");

    return (
      <button
        type="button"
        key={week.weekStart}
        onClick={() => setPickedStart(week.weekStart)}
        title={`${details}. Show this week above.`}
        aria-label={`${details}. Show this week above.`}
        aria-pressed={week.weekStart === picked.weekStart}
        className={`flex min-h-16 flex-col justify-center rounded-md border px-2 py-1.5 text-left text-sm transition-colors hover:brightness-[0.97] ${
          week.weekStart === picked.weekStart ? "ring-2 ring-accent/40" : ""
        } ${
          week.isCurrent
            ? "border-accent/30 bg-accent-soft/60"
            : isFuture
              ? "border-stone-200 bg-white"
              : "border-stone-200 bg-stone-100/70"
        }`}
      >
        {isFuture ? (
          // Later weeks: the goal if one is set already, and anything planned
          <span className="text-xs text-stone-400">
            {goal !== null ? `${direction === "at_most" ? "max" : "goal"} ${formatHours(goal)}` : "–"}
            {ahead > 0 && <span className="block">{formatHours(ahead)} planned</span>}
          </span>
        ) : goal === null ? (
          <span className={done > 0 ? "text-stone-600" : "text-stone-300"}>{done > 0 ? formatHours(done) : "–"}</span>
        ) : (
          <>
            <span className="tabular-nums">
              <span className="font-medium text-stone-900">{num(done)}</span>
              <span className="text-stone-500">
                {" "}
                / {formatHours(goal)}
                {direction === "at_most" ? " max" : ""}
              </span>
            </span>
            <GoalBar
              goal={goal}
              done={done}
              ahead={week.isPast ? 0 : ahead}
              direction={direction}
              color={category.color}
              className="mt-1"
            />
            {status && (
              <span className="mt-0.5 text-[11px] leading-tight">
                <GoalStatusLabel status={status} />
              </span>
            )}
          </>
        )}
      </button>
    );
  }

  // Phones: one small cell per week, colored by how the week went against its goal:
  // teal met (or within a limit), rose over a limit, gray short. This week and later weeks
  // aren't judged yet, unless this week already went over a limit.
  function phoneCell(category: { id: string; name: string }, week: MonthGridWeek) {
    const { goal, direction, done, ahead } = week.goals[category.id] ?? EMPTY;
    const isFuture = !week.isPast && !week.isCurrent;
    const when = week.isCurrent ? "this week" : `the week of ${week.label}`;
    const label =
      `${category.name}, ${when}: ${num(done)}h done` +
      (goal !== null ? ` of ${formatHours(goal)}${direction === "at_most" ? " max" : ""}` : ", no goal") +
      (!week.isPast && ahead > 0 ? `, ${num(ahead)}h planned` : "") +
      ". Show this week above.";

    let tone = "border-stone-200 bg-white text-stone-900";
    if (isFuture || goal === null) {
      tone = "border-stone-200 bg-white text-stone-400";
    } else if (directionOf(goal, direction) === "at_most") {
      if (done > goal) {
        tone = "border-transparent bg-rose-50 text-rose-700";
      } else if (week.isPast) {
        tone = "border-transparent bg-accent-soft text-accent";
      }
    } else if (done >= goal) {
      tone = "border-transparent bg-accent-soft text-accent";
    } else if (week.isPast) {
      tone = "border-transparent bg-stone-100 text-stone-500";
    }

    // Later weeks show what's planned so far, if anything
    const shown = isFuture ? ahead : done;
    return (
      <button
        type="button"
        key={week.weekStart}
        onClick={() => setPickedStart(week.weekStart)}
        aria-label={label}
        aria-pressed={week.weekStart === picked.weekStart}
        className={`rounded-md border py-1.5 text-center text-xs font-medium tabular-nums ${tone} ${
          week.weekStart === picked.weekStart ? "ring-2 ring-accent/50" : ""
        }`}
      >
        {shown > 0 ? num(shown) : "–"}
      </button>
    );
  }

  // The goal beside a category's name on phones: this week's, or else the latest week's that has one
  function goalLabel(categoryId: string) {
    const ordered = [...weeks.filter((week) => week.isCurrent), ...[...weeks].reverse()];
    const entry = ordered.map((week) => week.goals[categoryId]).find((goal) => goal && goal.goal !== null);
    if (!entry || entry.goal === null) {
      return "no goal";
    }
    return directionOf(entry.goal, entry.direction) === "at_most"
      ? `${formatHours(entry.goal)} max`
      : `${formatHours(entry.goal)} goal`;
  }
  const phoneColumns = `repeat(${weeks.length},minmax(0,1fr))`;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <CalendarSidebar
        groups={groups}
        hidden={hidden}
        onToggle={toggle}
        timeZone={timeZone}
        today={today}
        miniMonth={{ initialMonth: monthKey, selected: days.filter((day) => day.date.startsWith(monthKey)).map((day) => day.date) }}
        // The sidebar's goals follow the week picked, so they always match the card
        goals={
          picked.isCurrent
            ? sidebarGoals
            : {
                goals: picked.goals,
                weekStart: picked.weekStart,
                weekStillOpen: !picked.isPast,
                label: `Week of ${weekRange(picked.weekStart)}`,
                onBackToThisWeek: currentWeek ? () => setPickedStart(currentWeek.weekStart) : undefined,
              }
        }
        showLegend={false}
      />

      <div className="min-w-0">
        <WeekCard week={picked} categories={shownGroups.flatMap((group) => group.categories)} today={today} />
        <p className="mt-6 text-sm text-stone-600">
          Each week against that week&apos;s goal. <span className="hidden sm:inline">Click</span>
          <span className="sm:hidden">Tap</span> a week to see it above.
        </p>

        {/* Phones: each category's weeks in a row of small cells that fit the screen */}
        <div className="mt-3 rounded-xl border border-stone-200 bg-white px-4 pb-2 pt-3 sm:hidden">
          <div style={{ gridTemplateColumns: phoneColumns }} className="grid gap-1 pb-2 text-center text-[11px] text-stone-500">
            {weeks.map((week) => (
              <span key={week.weekStart} className={week.isCurrent ? "font-semibold text-accent" : ""}>
                {week.label}
              </span>
            ))}
          </div>
          {shownGroups.map((group) =>
            group.categories.map((category) => (
              <div key={category.id} className="border-t border-stone-100 py-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                    <span className="truncate">{category.name}</span>
                  </span>
                  <span className="whitespace-nowrap text-xs text-stone-500">{goalLabel(category.id)}</span>
                </div>
                <div style={{ gridTemplateColumns: phoneColumns }} className="grid gap-1">
                  {weeks.map((week) => phoneCell(category, week))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Wider screens: the full table */}
        <div className="mt-3 hidden overflow-x-auto rounded-xl border border-stone-200 bg-white px-4 pb-4 sm:block">
          <div className="min-w-[40rem]">
            {/* Week headers */}
            <div className="-mx-4 rounded-t-xl border-b border-stone-200 bg-stone-100 px-4 pt-3">
              <div style={{ gridTemplateColumns: columns }} className="grid items-center gap-2 pb-2 text-sm text-stone-500">
                <span />
                {weeks.map((week) => (
                  <button
                    type="button"
                    key={week.weekStart}
                    onClick={() => setPickedStart(week.weekStart)}
                    className={`rounded-md py-1.5 text-center font-medium transition-colors hover:bg-stone-200/70 ${
                      week.isCurrent ? "text-accent" : "text-stone-600"
                    } ${week.weekStart === picked.weekStart ? "bg-white" : ""}`}
                  >
                    {week.isCurrent ? "This week" : `Week of ${week.label}`}
                  </button>
                ))}
              </div>
            </div>

            {shownGroups.map((group) => (
              <div key={group.id} className="border-t border-stone-100 pt-2 first:border-t-0">
                <p className="px-1 pt-1 font-semibold">{group.name}</p>
                {group.categories.map((category) => (
                  <div key={category.id} style={{ gridTemplateColumns: columns }} className="grid items-center gap-2 py-1.5">
                    <span className="flex min-w-0 items-center gap-2.5 px-1 text-base">
                      <span className="size-3.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                      <span className="truncate">{category.name}</span>
                    </span>
                    {weeks.map((week) => cell(category, week))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

    </div>
  );
}

// "Nov 23 to 29", or "Nov 30 to Dec 6" across months, from a week's Monday ("YYYY-MM-DD")
function weekRange(weekStart: string) {
  const start = new Date(`${weekStart}T12:00:00Z`);
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const month = (date: Date) => date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const day = (date: Date) => date.getUTCDate();
  return month(start) === month(end)
    ? `${month(start)} ${day(start)} to ${day(end)}`
    : `${month(start)} ${day(start)} to ${month(end)} ${day(end)}`;
}

// The card on top of the Month view: the picked week by category. Each row has the week's
// bar (done solid, planned faded, past a limit striped), its numbers, and how it's going.
function WeekCard({
  week,
  categories,
  today,
}: {
  week: MonthGridWeek;
  categories: { id: string; name: string; color: string }[];
  today: string;
}) {
  const isFuture = !week.isPast && !week.isCurrent;
  const rows = categories
    .map((category) => ({ category, entry: week.goals[category.id] ?? EMPTY }))
    .filter(({ entry }) => entry.goal !== null || entry.done > 0 || entry.ahead > 0)
    // Goals first, then categories with time but no goal
    .sort((a, b) => Number(a.entry.goal === null) - Number(b.entry.goal === null));
  const done = rows.reduce((sum, { entry }) => sum + entry.done, 0);
  const ahead = rows.reduce((sum, { entry }) => sum + entry.ahead, 0);

  // This week: days left, counting today
  const sunday = new Date(new Date(`${week.weekStart}T12:00:00Z`).getTime() + 6 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const daysLeft =
    Math.round((Date.parse(`${sunday}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / (24 * 60 * 60 * 1000)) + 1;

  const summary = isFuture
    ? ahead > 0
      ? `${formatHours(ahead)} planned`
      : "Nothing planned yet"
    : week.isPast
      ? `${formatHours(done)} done`
      : `${formatHours(done)} done · ${formatHours(ahead)} planned · ${daysLeft === 1 ? "last day" : `${daysLeft} days left`}`;

  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h2 className="font-semibold">
            {week.isCurrent ? "This week" : "Week of"}
            {week.isCurrent ? ", " : " "}
            {weekRange(week.weekStart)}
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">{summary}</p>
        </div>
        <Link
          href={`/budget?view=week&week=${week.weekStart}`}
          className="shrink-0 text-sm font-medium text-accent hover:underline"
        >
          Open this week
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-stone-500">No goals or time this week.</p>
      ) : (
        <ul className="mt-3">
          {rows.map(({ category, entry }) => {
            const { goal, direction } = entry;
            const status = isFuture ? null : statusFor(entry, week.isPast);
            return (
              <li
                key={category.id}
                className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-t border-stone-100 py-2.5 text-sm first:border-t-0 sm:grid-cols-[9rem_minmax(0,1fr)_6.5rem_9rem]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                  <span className="truncate">{category.name}</span>
                </span>
                {goal !== null ? (
                  <GoalBar
                    goal={goal}
                    done={entry.done}
                    ahead={week.isPast ? 0 : entry.ahead}
                    direction={direction}
                    color={category.color}
                  />
                ) : (
                  <span className="text-xs text-stone-400">No goal</span>
                )}
                <span className="col-start-2 tabular-nums sm:col-start-auto sm:text-right">
                  <span className="font-medium text-stone-900">{num(entry.done)}</span>
                  <span className="text-stone-500">
                    {goal !== null ? ` of ${formatHours(goal)}${direction === "at_most" ? " max" : ""}` : "h"}
                  </span>
                </span>
                <span className="col-start-2 text-xs sm:col-start-auto">
                  {status ? (
                    <GoalStatusLabel status={status} />
                  ) : isFuture && entry.ahead > 0 ? (
                    <span className="text-stone-500">{formatHours(entry.ahead)} planned</span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
