"use client";

import { useState } from "react";
import { overlapNote } from "@/lib/clock-time";
import { formatHours } from "@/lib/hours";
import { niceScale, pickLabels } from "@/lib/chart-scale";
import type { TrendCategory, TrendDay, TrendWeek } from "@/lib/trends";

type View = "time" | "weekdays" | "hours";

// Three tabs, so they fit on a phone without scrolling. "Over time" picks days, weeks or months
// by itself from how long the range is.
const VIEWS: { key: View; label: string }[] = [
  { key: "time", label: "Over time" },
  { key: "weekdays", label: "By weekday" },
  { key: "hours", label: "By hour" },
];

// Up to about a month shows each day; up to about four months, each week; longer, each month
type Step = "days" | "weeks" | "months";
const stepFor = (dayCount: number): Step => (dayCount <= 31 ? "days" : dayCount <= 120 ? "weeks" : "months");

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// How much history an average line needs before it means something
const MIN_DAYS_FOR_AVERAGE = 7;
const MIN_WEEKS_FOR_AVERAGE = 2;
const MIN_MONTHS_FOR_AVERAGE = 2;

const CHART_HEIGHT = 220;

type PatternsCardProps = {
  periodLabel: string;
  days: TrendDay[];
  weeks: TrendWeek[];
  categories: TrendCategory[];
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// One bar of a chart: its hours by category (in the order of the categories shown)
type Bar = {
  key: string;
  // Under the bar, when there's room for it
  label: string;
  // For the hover text: "Nov 23", "Today (so far)"
  title: string;
  values: number[];
  // The real total, when it's less than the categories added up (overlaps counted once)
  clock?: number;
  overlap?: number;
  current?: boolean;
  // A bar with no data at all ("No Mon yet")
  empty?: boolean;
};

// One card, three ways to look at the same done time: over time (each day, week or month, by
// the range's length), the average weekday, and the average day hour by hour. Every view is stacked bars by category color,
// with an axis. Tapping a category in the legend hides it (tap again to bring it back), so any
// few can be compared; each category's own page is for looking at one alone.
export default function PatternsCard({ periodLabel, days, weeks, categories }: PatternsCardProps) {
  const [view, setView] = useState<View>("time");
  const step = stepFor(days.length);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = categories.filter((category) => !hidden.has(category.id));
  // Hide or bring back one category; the last one shown stays, so the chart is never empty
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) {
      next.delete(id);
    } else if (shown.length > 1) {
      next.add(id);
    }
    setHidden(next);
  };

  const subtitles: Record<View, string> = {
    time: `Hours each ${step === "days" ? "day" : step === "weeks" ? "week" : "month"}, ${periodLabel}`,
    weekdays: `Average hours on each weekday, ${periodLabel}`,
    hours: `Minutes in each hour of an average day, ${periodLabel}`,
  };

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Patterns</h2>
          <p className="mt-0.5 text-sm text-stone-500">{subtitles[view]}</p>
        </div>
        <div className="flex max-w-full rounded-full bg-stone-100 p-1" role="tablist" aria-label="Patterns view">
          {VIEWS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="tab"
              aria-selected={view === option.key}
              onClick={() => setView(option.key)}
              className={`shrink-0 rounded-full px-3 py-1 text-sm transition-colors ${
                view === option.key ? "bg-white font-medium text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {categories.length > 1 && (
        <div className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-stone-600">
          {categories.map((category) => {
            const isHidden = hidden.has(category.id);
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={!isHidden}
                title={isHidden ? `Show ${category.name}` : `Hide ${category.name}`}
                onClick={() => toggle(category.id)}
                className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-stone-100 ${
                  isHidden ? "text-stone-400 line-through" : ""
                }`}
              >
                {/* Filled when shown, an empty outline when hidden */}
                <span
                  className="box-border size-2.5 rounded-sm"
                  style={isHidden ? { border: `1.5px solid ${category.color}` } : { backgroundColor: category.color }}
                />
                {category.name}
              </button>
            );
          })}
          {hidden.size > 0 && (
            <button
              type="button"
              onClick={() => setHidden(new Set())}
              className="px-1.5 py-1 font-medium text-accent hover:text-accent-hover"
            >
              Show all
            </button>
          )}
        </div>
      )}

      <div className="mt-4">
        {view === "time" && step === "days" && <DaysView days={days} shown={shown} />}
        {view === "time" && step === "weeks" && <WeeksView weeks={weeks} shown={shown} />}
        {view === "time" && step === "months" && <MonthsView days={days} shown={shown} />}
        {view === "weekdays" && <WeekdaysView shown={shown} />}
        {view === "hours" && <HoursView shown={shown} />}
      </div>
    </section>
  );
}

// The one chart every view uses: an hours (or minutes) axis with dashed gridlines, stacked
// bars by category, a label under some bars, and an optional dashed average line
function StackedBars({
  bars,
  categories,
  unit = "hours",
  labels,
  average = null,
  averageLabel,
  waiting,
}: {
  bars: Bar[];
  categories: TrendCategory[];
  unit?: "hours" | "minutes";
  labels: Set<number>;
  average?: number | null;
  averageLabel?: string;
  // Why there's no average line yet
  waiting?: string;
}) {
  const show = (value: number) => (unit === "hours" ? formatHours(value) : `${Math.round(value)} min`);
  const heights = bars.map((bar) => sum(bar.values));
  const { top, step } = niceScale(Math.max(...heights, average ?? 0));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
  const gap = bars.length > 60 ? "gap-px" : bars.length > 24 ? "gap-0.5" : bars.length > 10 ? "gap-1.5" : "gap-4";
  // Few bars stay narrow, like in a chart, instead of stretching across the card
  const barWidth = bars.length <= 10 ? "max-w-16" : "";

  return (
    <>
      {averageLabel &&
        (average === null ? (
          waiting && <p className="mb-2 text-xs text-stone-400">{waiting}</p>
        ) : (
          <p className="mb-2 text-xs text-stone-500">
            <span className="tracking-widest">- - -</span> {averageLabel}{" "}
            <span className="font-medium text-stone-900">{show(average)}</span>
          </p>
        ))}

      <div className="grid grid-cols-[2.25rem_1fr]">
        {/* The axis's numbers */}
        <div className="relative text-[11px] tabular-nums text-stone-400" style={{ height: CHART_HEIGHT }}>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-2 translate-y-1/2" style={{ bottom: `${(tick / top) * 100}%` }}>
              {unit === "hours" ? Number(tick.toFixed(2)) : Math.round(tick)}
            </span>
          ))}
        </div>

        <div className="min-w-0">
          <div className="relative border-b border-l border-stone-300" style={{ height: CHART_HEIGHT }}>
            {ticks.slice(1).map((tick) => (
              <div
                key={tick}
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-stone-200"
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
            <div className={`absolute inset-0 flex items-end justify-around px-2 ${gap}`}>
              {bars.map((bar, index) => {
                const real = bar.clock ?? heights[index];
                const note = bar.clock !== undefined ? overlapNote(bar.overlap ?? 0, formatHours) : null;
                return (
                  <div
                    key={bar.key}
                    title={bar.empty ? `${bar.title}: none yet` : `${bar.title}: ${show(real)}${note ? ` (${note})` : ""}`}
                    className={`flex min-w-0 flex-1 flex-col-reverse gap-px ${barWidth}`}
                    style={{ height: `${(heights[index] / top) * 100}%` }}
                  >
                    {bar.values.map((value, categoryIndex) =>
                      value > 0 ? (
                        <span
                          key={categories[categoryIndex].id}
                          title={`${bar.title} · ${categories[categoryIndex].name}: ${show(value)}`}
                          className="last:rounded-t-[3px]"
                          style={{ flexGrow: value, backgroundColor: categories[categoryIndex].color }}
                        />
                      ) : null
                    )}
                  </div>
                );
              })}
            </div>
            {average !== null && (
              <div
                className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-stone-500"
                style={{ bottom: `${(average / top) * 100}%` }}
              />
            )}
          </div>

          {/* Labels, in the same columns as the bars */}
          <div className={`flex justify-around px-2 pt-1.5 text-[11px] text-stone-500 ${gap}`}>
            {bars.map((bar, index) => (
              <span
                key={bar.key}
                className={`flex min-w-0 flex-1 justify-center overflow-visible whitespace-nowrap ${barWidth} ${
                  bar.current ? "font-medium text-stone-700" : ""
                }`}
              >
                {labels.has(index) ? bar.label : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

// A day's (or week's) real total: overlapping events count once, and with one category
// shown, never more than its own hours
function realTotal(values: number[], clockHours: number) {
  const added = sum(values);
  const real = Math.min(added, clockHours);
  return real < added - 1 / 60 ? real : undefined;
}

// The categories shown: all of them, minus any hidden in the legend
type ViewProps = { shown: TrendCategory[] };

function DaysView({ days, shown }: ViewProps & { days: TrendDay[] }) {
  const bars: Bar[] = days.map((day, index) => {
    const values = shown.map((category) => category.dayHours[index]);
    return {
      key: day.date,
      label: day.isToday ? "Today" : day.label,
      title: day.isToday ? "Today (so far)" : day.label,
      values,
      clock: realTotal(values, day.clockHours),
      overlap: day.overlapHours,
      current: day.isToday,
    };
  });
  // Average over finished days (today isn't over yet)
  const finished = bars.filter((bar) => !bar.current).map((bar) => bar.clock ?? sum(bar.values));
  const average = finished.length >= MIN_DAYS_FOR_AVERAGE ? sum(finished) / finished.length : null;

  return (
    <StackedBars
      bars={bars}
      categories={shown}
      labels={pickLabels(bars.length, bars.findIndex((bar) => bar.current))}
      average={average}
      averageLabel="Average day"
      waiting="The average line shows after a full week."
    />
  );
}

function WeeksView({ weeks, shown }: ViewProps & { weeks: TrendWeek[] }) {
  const bars: Bar[] = weeks.map((week, index) => {
    const values = shown.map((category) => category.weekHours[index]);
    return {
      key: week.weekStart,
      label: week.label,
      title: week.isCurrent ? "This week (so far)" : week.dayCount < 7 ? `${week.label} (${week.dayCount} days)` : week.label,
      values,
      clock: realTotal(values, week.clockHours),
      overlap: week.overlapHours,
      current: week.isCurrent,
    };
  });
  // Average over full weeks (all 7 days in the period, and not this week)
  const full = bars
    .filter((bar, index) => weeks[index].dayCount === 7 && !bar.current)
    .map((bar) => bar.clock ?? sum(bar.values));
  const average = full.length >= MIN_WEEKS_FOR_AVERAGE ? sum(full) / full.length : null;

  return (
    <StackedBars
      bars={bars}
      categories={shown}
      labels={pickLabels(bars.length, bars.findIndex((bar) => bar.current))}
      average={average}
      averageLabel="Average week"
      waiting="The average line shows after 2 full weeks."
    />
  );
}

// "2026-11" -> "Nov", or "Nov 2026" when the period spans more than one year
const monthName = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const monthYear = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

function MonthsView({ days, shown }: ViewProps & { days: TrendDay[] }) {
  const months = new Map<string, { values: number[]; clock: number; overlap: number; current: boolean; dayCount: number }>();
  days.forEach((day, index) => {
    const key = day.date.slice(0, 7);
    const month = months.get(key) ?? {
      values: shown.map(() => 0),
      clock: 0,
      overlap: 0,
      current: false,
      dayCount: 0,
    };
    const dayValues = shown.map((category) => category.dayHours[index]);
    dayValues.forEach((value, categoryIndex) => {
      month.values[categoryIndex] += value;
    });
    // Each day's real total, so overlaps count once
    month.clock += Math.min(sum(dayValues), day.clockHours);
    month.overlap += day.overlapHours;
    month.current ||= day.isToday;
    month.dayCount++;
    months.set(key, month);
  });

  const keys = [...months.keys()];
  const manyYears = new Set(keys.map((key) => key.slice(0, 4))).size > 1;
  const nameOf = (key: string) => (manyYears ? monthYear : monthName).format(new Date(`${key}-15T12:00:00Z`));
  const firstIsPartial = !days[0]?.date.endsWith("-01");

  const bars: Bar[] = keys.map((key, index) => {
    const month = months.get(key)!;
    const partial = index === 0 && firstIsPartial;
    return {
      key,
      label: month.current ? "This month" : nameOf(key),
      title: month.current ? `${nameOf(key)} (so far)` : partial ? `${nameOf(key)} (${month.dayCount} days)` : nameOf(key),
      values: month.values,
      clock: month.clock < sum(month.values) - 1 / 60 ? month.clock : undefined,
      overlap: month.overlap,
      current: month.current,
    };
  });
  // Average over full months: not this month, and not a first month that started partway
  const full = bars
    .filter((bar, index) => !bar.current && !(index === 0 && firstIsPartial))
    .map((bar) => bar.clock ?? sum(bar.values));
  const average = full.length >= MIN_MONTHS_FOR_AVERAGE ? sum(full) / full.length : null;

  return (
    <StackedBars
      bars={bars}
      categories={shown}
      labels={pickLabels(bars.length, bars.findIndex((bar) => bar.current), 8)}
      average={average}
      averageLabel="Average month"
      waiting="The average line shows after 2 full months."
    />
  );
}

function WeekdaysView({ shown }: { shown: TrendCategory[] }) {
  const bars: Bar[] = WEEKDAYS.map((weekday, index) => {
    const values = shown.map((category) => category.weekdayAverage[index]);
    return {
      key: weekday,
      label: weekday,
      title: `Average ${weekday}`,
      values: values.map((value) => value ?? 0),
      empty: values.every((value) => value === null),
    };
  });
  return <StackedBars bars={bars} categories={shown} labels={pickLabels(7)} />;
}

function HoursView({ shown }: { shown: TrendCategory[] }) {
  const hourName = (hour: number) => (hour === 0 ? "12 AM" : hour < 12 ? `${hour} AM` : hour === 12 ? "12 PM" : `${hour - 12} PM`);
  const shortName = (hour: number) => (hour === 0 ? "12a" : hour < 12 ? `${hour}a` : hour === 12 ? "12p" : `${hour - 12}p`);
  const bars: Bar[] = Array.from({ length: 24 }, (_, hour) => ({
    key: String(hour),
    label: shortName(hour),
    title: hourName(hour),
    values: shown.map((category) => category.hourMinutes[hour]),
  }));
  return <StackedBars bars={bars} categories={shown} unit="minutes" labels={new Set([0, 6, 12, 18])} />;
}
