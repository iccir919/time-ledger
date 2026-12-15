"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { overlapNote } from "@/lib/clock-time";
import { formatHours } from "@/lib/hours";
import { niceScale, pickLabels } from "@/lib/chart-scale";
import type { TrendCategory, TrendDay, TrendWeek } from "@/lib/trends";

type GroupBy = "day" | "week" | "month" | "weekday" | "hour";

// Where this browser remembers the chart's Group by and Done / + Planned
const SETTINGS_KEY = "trends-chart";

// "Group by", under the chart, like the original time tracker. An option shows only when the
// range is long enough for it: weeks and weekdays need two weeks, months need about two months.
const GROUPS: { key: GroupBy; label: string; short: string; minDays: number }[] = [
  { key: "day", label: "Day", short: "Day", minDays: 0 },
  { key: "week", label: "Week", short: "Week", minDays: 14 },
  { key: "month", label: "Month", short: "Month", minDays: 45 },
  { key: "weekday", label: "Weekday", short: "Weekday", minDays: 14 },
  { key: "hour", label: "Time of day", short: "Hour", minDays: 0 },
];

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
  // On Trends: the categories breakdown under the chart, each linking to its page with this
  // range ("range=1m"). Left out on a category's own page.
  breakdownQuery?: string;
  // On Trends: what's still planned on each day of this week, per category (day goals and Plan
  // blocks), for the "Done + planned" switch
  planned?: { dates: string[]; byCategory: Record<string, number[]> };
  // On Trends: the range switch, shown at the top of the card so it clearly sets the chart
  rangePicker?: ReactNode;
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// One bar of a chart: its hours by category (in the order of the categories shown)
type Bar = {
  key: string;
  // Under the bar, when there's room for it; shortLabel replaces it on a phone ("M")
  label: string;
  shortLabel?: string;
  // For the hover text: "Nov 23", "Today (so far)"
  title: string;
  values: number[];
  // Still planned, per category, drawn outlined on top (with "Done + planned" on)
  planned?: number[];
  // A day after today: only planned time
  future?: boolean;
  // The real total, when it's less than the categories added up (overlaps counted once)
  clock?: number;
  overlap?: number;
  current?: boolean;
  // A bar with no data at all ("No Mon yet")
  empty?: boolean;
};

// The chart card, like the original time tracker: stacked bars by category, grouped by day,
// week, month, average weekday or time of day (chosen under the chart). Hovering or tapping a
// bar shows its total and each category. Every view is stacked bars by category color,
// with an axis. Tapping a category in the legend hides it (tap again to bring it back), so any
// few can be compared; each category's own page is for looking at one alone.
export default function PatternsCard({
  periodLabel,
  days,
  weeks,
  categories,
  breakdownQuery,
  planned,
  rangePicker,
}: PatternsCardProps) {
  const groups = GROUPS.filter((group) => days.length >= group.minDays);
  const [picked, setGroup] = useState<GroupBy>("day");
  // A choice the range is too short for falls back to Day
  const group = groups.some((option) => option.key === picked) ? picked : "day";
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = categories.filter((category) => !hidden.has(category.id));
  // "Done + planned": only offered when the range runs to today and something is planned
  const hasPlanned =
    !!planned &&
    group !== "weekday" &&
    group !== "hour" &&
    days.at(-1)?.isToday === true &&
    Object.values(planned.byCategory).some((hours) => hours.some((value) => value > 0.005));
  const [withPlanned, setWithPlanned] = useState(true);

  // Group by and Done / + Planned are remembered in this browser for next time. Read after the
  // first paint (the server can't see them), and written on each change. Storage can be
  // missing or full, so both are wrapped.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
      if (GROUPS.some((option) => option.key === saved.group)) {
        setGroup(saved.group);
      }
      if (typeof saved.withPlanned === "boolean") {
        setWithPlanned(saved.withPlanned);
      }
    } catch {
      // Nothing saved, or storage isn't available: keep the defaults
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ group: picked, withPlanned }));
    } catch {
      // Storage isn't available: the choice just isn't remembered
    }
  }, [picked, withPlanned]);
  const plan = hasPlanned && withPlanned ? planned! : null;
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

  // Done, or done plus what's still planned this week
  const plannedSwitch = (
    <div className="flex w-fit gap-0.5 rounded-full bg-stone-100 p-1 text-xs" role="radiogroup" aria-label="Show">
      {[
        { value: false, label: "Done" },
        { value: true, label: "+ Planned" },
      ].map((option) => (
        <button
          key={option.label}
          type="button"
          role="radio"
          aria-checked={withPlanned === option.value}
          onClick={() => setWithPlanned(option.value)}
          className={`whitespace-nowrap rounded-full px-3 py-1 transition-colors ${
            withPlanned === option.value ? "bg-white font-medium text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );

  const titles: Record<GroupBy, string> = {
    day: "Hours each day",
    week: "Hours each week",
    month: "Hours each month",
    weekday: "Average hours on each weekday",
    hour: "Minutes in each hour of an average day",
  };

  return (
    <section className="mt-4 rounded-xl border border-stone-200 bg-white p-5">
      {rangePicker ? (
        <>
          {/* Trends: the ranges on top (with the switch beside them from sm up), then the dates */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="sm:max-w-[34rem] sm:flex-1">{rangePicker}</div>
            {hasPlanned && <div className="hidden sm:block">{plannedSwitch}</div>}
          </div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-[15px] font-semibold tabular-nums">{periodLabel}</p>
            {hasPlanned && <div className="sm:hidden">{plannedSwitch}</div>}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">{titles[group]}</h2>
            <p className="mt-0.5 text-sm text-stone-500">{periodLabel}</p>
          </div>
          {hasPlanned && plannedSwitch}
        </div>
      )}

      {categories.length > 1 && breakdownQuery === undefined && (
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
        {group === "day" && <DaysView days={days} shown={shown} plan={plan} />}
        {group === "week" && <WeeksView weeks={weeks} shown={shown} plan={plan} />}
        {group === "month" && <MonthsView days={days} shown={shown} plan={plan} />}
        {group === "weekday" && <WeekdaysView shown={shown} />}
        {group === "hour" && <HoursView shown={shown} />}
      </div>

      {/* Group by, under the chart: the app's own switch, small enough to fit on a phone */}
      {groups.length > 1 && (
        <div className="mt-5 flex gap-0.5 rounded-full bg-stone-100 p-1" role="radiogroup" aria-label="Group by">
          {groups.map((option) => (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={group === option.key}
              onClick={() => setGroup(option.key)}
              className={`flex-1 whitespace-nowrap rounded-full px-1 py-1.5 text-xs transition-colors sm:text-sm ${
                group === option.key ? "bg-white font-medium text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <span className="sm:hidden">{option.short}</span>
              <span className="hidden sm:inline">{option.label}</span>
            </button>
          ))}
        </div>
      )}

      {breakdownQuery !== undefined && (
        <Breakdown
          categories={categories}
          dayCount={days.length}
          hidden={hidden}
          toggle={toggle}
          query={breakdownQuery}
          plan={plan}
        />
      )}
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
  const heights = bars.map((bar) => sum(bar.values) + sum(bar.planned ?? []));
  const { top, step } = niceScale(Math.max(...heights, average ?? 0));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
  const gap = bars.length > 60 ? "gap-px" : bars.length > 24 ? "gap-0.5" : bars.length > 10 ? "gap-1.5" : "gap-4";
  // Few bars stay narrow, like in a chart, instead of stretching across the card
  const barWidth = bars.length <= 10 ? "max-w-16" : "";
  // The bar being hovered (or tapped, on a phone): its box shows the total and each category
  const [active, setActive] = useState<number | null>(null);
  // Which bar is under a point: the bars share the row (inside its 0.5rem padding) evenly
  const barAt = (row: HTMLElement, clientX: number) => {
    const box = row.getBoundingClientRect();
    const inner = box.width - 16;
    const share = (clientX - box.left - 8) / inner;
    return Math.min(bars.length - 1, Math.max(0, Math.floor(share * bars.length)));
  };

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
            {/* On a phone the bars are too thin to tap one by one, so the whole chart is the
                target: a touch picks the bar under the finger, and sliding moves between them.
                Up and down still scrolls the page. Tapping the same bar again closes the box. */}
            <div
              className={`absolute inset-0 flex touch-pan-y items-end justify-around px-2 ${gap}`}
              onPointerDown={(event) => {
                if (event.pointerType === "mouse") {
                  return;
                }
                const index = barAt(event.currentTarget, event.clientX);
                setActive(index === active ? null : index);
              }}
              onPointerMove={(event) => {
                if (event.pointerType !== "mouse" && event.buttons > 0) {
                  setActive(barAt(event.currentTarget, event.clientX));
                }
              }}
            >
              {bars.map((bar, index) => {
                const real = bar.clock ?? heights[index];
                const note = bar.clock !== undefined ? overlapNote(bar.overlap ?? 0, formatHours) : null;
                return (
                  // The whole column is the target (even a short bar), so it's easy to hover or tap
                  <div
                    key={bar.key}
                    onMouseEnter={() => setActive(index)}
                    onMouseLeave={() => setActive(null)}
                    aria-label={bar.empty ? `${bar.title}: none yet` : `${bar.title}: ${show(real)}${note ? ` (${note})` : ""}`}
                    className={`flex h-full min-w-0 flex-1 cursor-default flex-col justify-end ${barWidth} ${
                      active !== null && active !== index ? "opacity-50" : ""
                    }`}
                  >
                    {/* Done, solid, then anything still planned on top, outlined */}
                    <div className="flex flex-col-reverse gap-px" style={{ height: `${(heights[index] / top) * 100}%` }}>
                      {bar.values.map((value, categoryIndex) =>
                        value > 0 ? (
                          <span
                            key={categories[categoryIndex].id}
                            className="last:rounded-t-[3px]"
                            style={{ flexGrow: value, backgroundColor: categories[categoryIndex].color }}
                          />
                        ) : null
                      )}
                      {sum(bar.planned ?? []) > 0.005 && (
                        <span
                          className="flex flex-col-reverse rounded-t-[3px] outline-1 -outline-offset-1 outline-stone-500 outline-dashed"
                          style={{ flexGrow: sum(bar.planned ?? []) }}
                        >
                          {(bar.planned ?? []).map((value, categoryIndex) =>
                            value > 0.005 ? (
                              <span
                                key={`planned-${categories[categoryIndex].id}`}
                                style={{ flexGrow: value, backgroundColor: `${categories[categoryIndex].color}47` }}
                              />
                            ) : null
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {average !== null && (
              <div
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-stone-400"
                style={{ bottom: `${(average / top) * 100}%` }}
              />
            )}
            {active !== null && bars[active] && (
              <Tooltip
                bar={bars[active]}
                total={bars[active].clock ?? sum(bars[active].values)}
                categories={categories}
                show={show}
                // Left half: the box opens to the right of the bar; right half: to the left
                left={active < bars.length / 2}
                position={((active + 0.5) / bars.length) * 100}
              />
            )}
          </div>

          {/* Labels, in the same columns as the bars */}
          <div className={`flex justify-around px-2 pt-1.5 text-[11px] text-stone-500 ${gap}`}>
            {bars.map((bar, index) => (
              <span
                key={bar.key}
                className={`flex min-w-0 flex-1 justify-center overflow-visible whitespace-nowrap ${barWidth} ${
                  bar.current ? "font-semibold text-stone-900" : ""
                }`}
              >
                {labels.has(index) &&
                  (bar.shortLabel ? (
                    <>
                      <span className="sm:hidden">{bar.shortLabel}</span>
                      <span className="hidden sm:inline">{bar.label}</span>
                    </>
                  ) : (
                    bar.label
                  ))}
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

// Which bars get a label under the day chart. Up to 16 bars: all of them (each is a weekday).
// Longer: the usual picks, the last planned day when there's room, and nothing right next to
// Today, so labels never run into each other.
const dayLabels = (bars: Bar[]) => {
  if (bars.length <= 16) {
    return new Set(bars.map((_, index) => index));
  }
  const today = bars.findIndex((bar) => bar.current);
  const labels = pickLabels(bars.length, today);
  const last = bars.length - 1;
  if (bars[last]?.future && ![...labels].some((index) => index >= last - 2)) {
    labels.add(last);
  }
  if (today >= 0) {
    // Keep clear of Today: drop labels within 2 bars of it
    for (const index of [...labels]) {
      if (index !== today && Math.abs(index - today) <= 2) {
        labels.delete(index);
      }
    }
    labels.add(today);
  }
  return labels;
};
type Plan = { dates: string[]; byCategory: Record<string, number[]> } | null;

// What's still planned on a date, per shown category (zeros when nothing, or the switch is off)
const plannedOn = (plan: Plan, shown: TrendCategory[], date: string) => {
  const index = plan ? plan.dates.indexOf(date) : -1;
  return shown.map((category) => (index >= 0 ? (plan!.byCategory[category.id]?.[index] ?? 0) : 0));
};
const dayLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const weekdayOf = (date: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

function DaysView({ days, shown, plan }: ViewProps & { days: TrendDay[]; plan: Plan }) {
  const bars: Bar[] = days.map((day, index) => {
    const values = shown.map((category) => category.dayHours[index]);
    return {
      key: day.date,
      label: day.isToday ? "Today" : day.label,
      shortLabel: day.isToday ? "Today" : day.label,
      // "Mon, Dec 14" in the hover box
      title: day.isToday ? `Today, ${weekdayOf(day.date)}, ${day.label} (so far)` : `${weekdayOf(day.date)}, ${day.label}`,
      values,
      planned: day.isToday ? plannedOn(plan, shown, day.date) : undefined,
      clock: realTotal(values, day.clockHours),
      overlap: day.overlapHours,
      current: day.isToday,
    };
  });
  // With "Done + planned": the rest of this week after today, planned time only
  const today = days.at(-1)?.date ?? "";
  for (const date of plan?.dates.filter((date) => date > today) ?? []) {
    const label = dayLabel.format(new Date(`${date}T12:00:00Z`));
    bars.push({
      key: date,
      label: weekdayOf(date),
      shortLabel: weekdayOf(date),
      title: `${weekdayOf(date)}, ${label} (planned)`,
      values: shown.map(() => 0),
      planned: plannedOn(plan, shown, date),
      future: true,
    });
  }
  // Two weeks or so: every bar named by its weekday ("Mon", or "M" on a phone), today in bold
  if (bars.length <= 16) {
    for (const bar of bars) {
      const weekday = weekdayOf(bar.key);
      bar.label = weekday;
      bar.shortLabel = weekday.slice(0, 1);
    }
  }
  // Average over finished days (not today, and not days ahead)
  const finished = bars.filter((bar) => !bar.current && !bar.future).map((bar) => bar.clock ?? sum(bar.values));
  const average = finished.length >= MIN_DAYS_FOR_AVERAGE ? sum(finished) / finished.length : null;

  return (
    <StackedBars
      bars={bars}
      categories={shown}
      labels={dayLabels(bars)}
      average={average}
      averageLabel="Average day"
      waiting="The average line shows after a full week."
    />
  );
}

function WeeksView({ weeks, shown, plan }: ViewProps & { weeks: TrendWeek[]; plan: Plan }) {
  const bars: Bar[] = weeks.map((week, index) => {
    const values = shown.map((category) => category.weekHours[index]);
    // This week, with "Done + planned": everything still planned this week
    const planned =
      week.isCurrent && plan
        ? shown.map((category) => sum(plan.byCategory[category.id] ?? []))
        : undefined;
    return {
      planned,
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

function MonthsView({ days, shown, plan }: ViewProps & { days: TrendDay[]; plan: Plan }) {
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
      // This month, with "Done + planned": what's still planned this week in this month
      planned:
        month.current && plan
          ? shown.map((category) =>
              sum((plan.byCategory[category.id] ?? []).filter((_, dayIndex) => plan.dates[dayIndex].startsWith(key)))
            )
          : undefined,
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

// Under the chart on Trends: each category's hours and share for the range, biggest first, as
// plain rows with a thin bar. With "Done + planned", the bar adds what's still planned this week
// (outlined) and the hours say "+ 24h planned". Tapping a row hides it from the chart (tap again
// to bring it back); the name opens the category's own page.
function Breakdown({
  categories,
  dayCount,
  hidden,
  toggle,
  query,
  plan,
}: {
  categories: TrendCategory[];
  dayCount: number;
  hidden: Set<string>;
  toggle: (id: string) => void;
  query: string;
  plan: Plan;
}) {
  const plannedOf = (category: TrendCategory) => sum(plan?.byCategory[category.id] ?? []);
  const sorted = [...categories].sort((a, b) => b.total - a.total);
  const total = sum(categories.map((category) => category.total));
  const top = Math.max(0, ...sorted.map((category) => category.total + plannedOf(category)));
  return (
    <div className="mt-5 border-t border-stone-100 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm tabular-nums text-stone-500">
        <span className="text-xs">Tap a category to hide it from the chart</span>
        <span>
          <span className="font-medium text-stone-900">{formatHours(total)}</span> total ·{" "}
          <span className="font-medium text-stone-900">{formatHours(total / dayCount)}</span> a day
        </span>
      </div>
      <ul className="mt-2">
        {sorted.map((category) => {
          const isHidden = hidden.has(category.id);
          const planned = plannedOf(category);
          return (
            <li
              key={category.id}
              role="button"
              tabIndex={0}
              aria-pressed={!isHidden}
              onClick={() => toggle(category.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  toggle(category.id);
                }
              }}
              className={`grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 border-t border-stone-100 py-2.5 text-sm first:border-t-0 sm:grid-cols-[10rem_1fr_12rem_2.75rem] ${
                isHidden ? "opacity-40" : ""
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: category.color }} />
                {category.id === "uncategorized" ? (
                  <span className={`truncate ${isHidden ? "line-through" : ""}`}>{category.name}</span>
                ) : (
                  <Link
                    href={`/trends/${category.id}?${query}`}
                    onClick={(event) => event.stopPropagation()}
                    className={`truncate hover:underline ${isHidden ? "line-through" : ""}`}
                  >
                    {category.name}
                  </Link>
                )}
              </span>
              {/* The bar: done solid, then planned outlined (from sm up) */}
              <span className="hidden h-1.5 overflow-hidden rounded-full bg-stone-100 sm:flex">
                <span style={{ width: `${top > 0 ? (category.total / top) * 100 : 0}%`, backgroundColor: category.color }} />
                {planned > 0.005 && (
                  <span
                    className="rounded-r-full outline-1 -outline-offset-1 outline-stone-500 outline-dashed"
                    style={{ width: `${(planned / top) * 100}%`, backgroundColor: `${category.color}47` }}
                  />
                )}
              </span>
              <span className="text-right tabular-nums">
                <span className="font-semibold">{formatHours(category.total)}</span>
                {planned > 0.005 && <span className="text-xs text-stone-500"> + {formatHours(planned)} planned</span>}
              </span>
              <span className="hidden text-right text-xs tabular-nums text-stone-500 sm:inline">
                {Math.round(category.share * 100)}%
              </span>
            </li>
          );
        })}
      </ul>
      {/* What solid and tinted mean, when planned time is showing */}
      {plan && (
        <div className="mt-2 flex items-center gap-3 text-xs text-stone-500">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] bg-stone-500" />
            done
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] bg-stone-500/30 outline-1 -outline-offset-1 outline-stone-500 outline-dashed" />
            planned
          </span>
        </div>
      )}
    </div>
  );
}

// The box over a hovered or tapped bar: its title, the total, and each category, most first
function Tooltip({
  bar,
  total,
  categories,
  show,
  left,
  position,
}: {
  bar: Bar;
  total: number;
  categories: TrendCategory[];
  show: (value: number) => string;
  left: boolean;
  position: number;
}) {
  const parts = bar.values
    .map((value, index) => ({ category: categories[index], value, planned: bar.planned?.[index] ?? 0 }))
    .filter((part) => part.value > 0 || part.planned > 0.005)
    .sort((a, b) => b.value + b.planned - (a.value + a.planned));
  const plannedTotal = sum(bar.planned ?? []);
  return (
    <div
      className="pointer-events-none absolute top-2 z-10 w-max max-w-[14rem] rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs shadow-lg"
      style={left ? { left: `calc(${position}% + 12px)` } : { right: `calc(${100 - position}% + 12px)` }}
    >
      <p className="font-medium text-stone-900">{bar.title}</p>
      {bar.empty ? (
        <p className="mt-1 text-stone-500">None yet</p>
      ) : (
        <>
          <p className="mt-1 font-semibold tabular-nums">
            {bar.future ? `Planned: ${show(plannedTotal)}` : `Total: ${show(total)}`}
            {!bar.future && plannedTotal > 0.005 && (
              <span className="font-normal text-stone-500"> + {show(plannedTotal)} planned</span>
            )}
          </p>
          <ul className="mt-1.5 space-y-0.5 border-t border-stone-100 pt-1.5">
            {parts.map((part) => (
              <li key={part.category.id} className="flex items-center justify-between gap-4 tabular-nums">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: part.category.color }} />
                  <span className="truncate text-stone-600">{part.category.name}</span>
                </span>
                <span className="font-medium">
                  {bar.future ? show(part.planned) : show(part.value)}
                  {!bar.future && part.planned > 0.005 && (
                    <span className="font-normal text-stone-500"> + {show(part.planned)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
