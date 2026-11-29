"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { buttonClasses } from "@/components/button";
import DayRecord from "@/components/day-record";
import { clockHours } from "@/lib/clock-time";
import { type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";
import type { WeekGoals } from "@/lib/week-goals";
import { saveDayPlan } from "./actions";
import CalendarSidebar from "./calendar-sidebar";
import { UNCATEGORIZED, useHiddenCategories } from "./use-hidden-categories";
import PlanBlockDialog, { type BlockDraft } from "./plan-block-dialog";
import { draftAt, type CalendarBlock } from "./week-calendar";

// Plan → Grid: the week's numbers. The totals, then each category's week ("6 / 21h") and the
// hours per day: done on past days, a field to type the plan on today and later days. Goals
// are set in the sidebar (the same one the calendar has). Wide cards show all 7 days as
// columns; narrower ones (phones) show one day at a time, picked from a strip of the week's
// days. Which layout shows is decided by the card's own width (a container query).

// Name, week, then the 7 days
const COLUMNS = "minmax(7rem,10rem) 6.5rem repeat(7,minmax(4.5rem,1fr))";

type GridDay = {
  date: string;
  weekday: string;
  dayNumber: string;
  // e.g. "Fri, Nov 27", for the popup's day picker
  label: string;
  startMs: number;
  endMs: number;
};

type GridGroup = {
  id: string;
  name: string;
  categories: { id: string; name: string; color: string }[];
};

type GridCategory = GridGroup["categories"][number];

type DayKind = "past" | "today" | "future";

type WeekGridProps = {
  weekStart: string;
  groups: GridGroup[];
  days: GridDay[];
  today: string;
  // Each category's goal and the week's progress, the same numbers the sidebar shows
  goals: WeekGoals;
  // The week's events and plan blocks, for the day card above the grid
  blocks: CalendarBlock[];
  // The week's categorized events, so totals can count overlapping time once
  doneIntervals: { categoryId: string; startMs: number; endMs: number }[];
  // Hours keyed by "<categoryId>:<date>":
  // actual (tracked), typed (typed into the grid), scheduled (Plan calendar blocks)
  actual: Record<string, number>;
  typed: Record<string, number>;
  scheduled: Record<string, number>;
  // Adding plan blocks needs a Plan calendar
  canAddBlocks: boolean;
  // Logging done time needs a Log calendar
  canLog: boolean;
  timeZone: string;
  // Minutes since midnight today, or null when today isn't in this week
  nowMinutes: number | null;
};

type SaveStatus = "saving" | "saved" | "error";

function cellKey(categoryId: string, date: string) {
  return `${categoryId}:${date}`;
}

// 2.25 -> "2.25"
function num(hours: number) {
  return String(Number(hours.toFixed(2)));
}

function asText(values: Record<string, number>) {
  const text: Record<string, string> = {};
  for (const [key, hours] of Object.entries(values)) {
    text[key] = String(hours);
  }
  return text;
}

// "" (empty field) -> null; anything else -> a number of hours, never below 0 ("1,5" works too)
function hoursOrNull(text: string | undefined) {
  const trimmed = (text ?? "").trim().replace(",", ".");
  return trimmed === "" ? null : Math.max(0, Number(trimmed) || 0);
}

export default function WeekGrid({
  weekStart,
  groups,
  days,
  today,
  goals,
  blocks,
  doneIntervals,
  actual,
  typed,
  scheduled,
  timeZone,
  nowMinutes,
  canAddBlocks,
  canLog,
}: WeekGridProps) {
  const categories = groups.flatMap((group) => group.categories);

  // Unchecked in the sidebar: their rows are hidden (the week's totals still count them)
  const { hidden, toggle } = useHiddenCategories();
  const shownGroups = groups
    .map((group) => ({ ...group, categories: group.categories.filter((category) => !hidden.has(category.id)) }))
    .filter((group) => group.categories.length > 0);
  const shownCategories = shownGroups.flatMap((group) => group.categories);
  const shownIds = new Set(shownCategories.map((category) => category.id));

  // Day plans: each one's text, so a field can be empty while you type. Keyed by "<categoryId>:<date>".
  const [dayText, setDayText] = useState<Record<string, string>>(() => asText(typed));
  const [dayStatus, setDayStatus] = useState<Record<string, SaveStatus>>({});
  // The field being typed in, so new values from the server don't overwrite it
  const [editingKey, setEditingKey] = useState<string | null>(null);

  // When the server sends new values (after a save), take them, except in the field you're
  // typing in. This is React's "adjust state when a prop changes" pattern.
  const [lastTyped, setLastTyped] = useState(typed);
  if (typed !== lastTyped) {
    setLastTyped(typed);
    setDayText((current) => {
      const next = asText(typed);
      if (editingKey && editingKey in current) {
        next[editingKey] = current[editingKey];
      }
      return next;
    });
  }

  const read = (values: Record<string, number>) => (key: string) => values[key] ?? 0;
  const actualAt = read(actual);
  const scheduledAt = read(scheduled);
  // What's typed in a day right now (0 when empty), so cells react as you type
  const typedAt = (key: string) => hoursOrNull(dayText[key]) ?? 0;
  // A day's plan: the bigger of what's typed and what's scheduled
  const plannedAt = (key: string) => Math.max(typedAt(key), scheduledAt(key));

  // Dates are "YYYY-MM-DD", so comparing them as text puts them in order
  const kindOf = (date: string): DayKind => (date === today ? "today" : date > today ? "future" : "past");

  const goalOf = (categoryId: string) =>
    goals[categoryId] ?? { goal: null, direction: "at_least" as GoalDirection, done: 0, ahead: 0 };

  const weekStartMs = days[0].startMs;
  const weekEndMs = days[days.length - 1].endMs;

  // The day picked: the day card above the grid shows it, and on phones the rows show it.
  // Starts on today, or the first day of another week.
  const [selectedDate, setSelectedDate] = useState(() =>
    days.some((day) => day.date === today) ? today : days[0].date
  );
  const selectedDay = days.find((day) => day.date === selectedDate) ?? days[0];
  // The one cell clicked (category and day), so only it gets the outline; null when a day was
  // picked from its heading or the phone strip
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  function pickCell(categoryId: string, date: string) {
    setSelectedDate(date);
    setPickedKey(cellKey(categoryId, date));
  }
  function pickDay(date: string) {
    setSelectedDate(date);
    setPickedKey(null);
  }

  // "+ Add" on the day card: the picked day, at the next full hour today or 9 AM another day
  const [draft, setDraft] = useState<BlockDraft | null>(null);
  const closeDialog = useCallback(() => setDraft(null), []);
  const canAdd = canAddBlocks || canLog;
  function addToDay() {
    setDraft(
      selectedDay.date === today && nowMinutes !== null
        ? draftAt(selectedDay.date, Math.ceil(nowMinutes / 60) * 60)
        : draftAt(selectedDay.date, 9 * 60)
    );
  }

  // On wide screens the day card stays at the top of the window while you scroll the grid, and
  // the grid's day headings stick just under it. This keeps the headings below the card.
  const dayCardRef = useRef<HTMLElement>(null);
  const [dayCardHeight, setDayCardHeight] = useState(0);
  useEffect(() => {
    const card = dayCardRef.current;
    if (!card) {
      return;
    }
    const observer = new ResizeObserver(() => setDayCardHeight(card.offsetHeight));
    observer.observe(card);
    return () => observer.disconnect();
  }, []);

  // Save one day's typed hours when its field loses focus, if they changed
  async function saveDayField(categoryId: string, date: string) {
    setEditingKey(null);
    const key = cellKey(categoryId, date);
    const hours = hoursOrNull(dayText[key]);
    // 0 and empty both mean "no typed plan"
    const next = hours === 0 ? null : hours;
    if (next === (typed[key] ?? null)) {
      return;
    }
    setDayStatus((current) => ({ ...current, [key]: "saving" }));
    const result = await saveDayPlan(date, categoryId, next);
    setDayStatus((current) => ({ ...current, [key]: result.error ? "error" : "saved" }));
    if (!result.error) {
      clearSavedLater(setDayStatus, key);
    }
  }

  // A category's week, in numbers only: "6 / 21h", "4.5 / 0h max", or just "6h" without a goal
  function weekNumbers(category: GridCategory) {
    const { goal, direction, done } = goalOf(category.id);
    if (goal === null) {
      return <span className={done > 0 ? "text-stone-600" : "text-stone-300"}>{done > 0 ? formatHours(done) : "–"}</span>;
    }
    return (
      <span className="whitespace-nowrap">
        <span className="font-medium text-stone-900">{num(done)}</span>
        <span className="text-stone-500">
          {" "}
          / {formatHours(goal)}
          {direction === "at_most" ? " max" : ""}
        </span>
      </span>
    );
  }

  // One category on one day: what happened (past), or a field to type the plan (today and later)
  // `picked` outlines the cell when its day is the one in the day card (wide layout only).
  // `inList` is the phone list: a bigger field with no tile around it.
  function dayCell(category: GridCategory, day: GridDay, picked = false, inList = false) {
    const key = cellKey(category.id, day.date);
    const kind = kindOf(day.date);
    const { goal, direction } = goalOf(category.id);

    if (kind === "past") {
      return (
        <PastCell
          key={day.date}
          onPick={() => pickCell(category.id, day.date)}
          label={`${category.name}, ${day.label}`}
          done={actualAt(key)}
          planned={plannedAt(key)}
          goal={goal}
          direction={direction}
          picked={picked}
          doneBefore={days
            .filter((d) => d.date < day.date)
            .reduce((sum, d) => sum + actualAt(cellKey(category.id, d.date)), 0)}
        />
      );
    }

    return (
      // A fixed size, so typing doesn't change it. Clicking anywhere on the tile picks its day
      // and types into it. The number looks like plain text until then.
      <div
        key={day.date}
        onClick={(event) => {
          pickCell(category.id, day.date);
          event.currentTarget.querySelector("input")?.focus();
        }}
        className={
          inList
            ? "flex cursor-pointer flex-col items-stretch gap-0.5"
            : `flex h-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border px-1 transition-colors ${
                kind === "today" ? "bg-accent-soft/40" : "bg-white"
              } ${picked ? "border-accent/50 ring-1 ring-accent/30" : "border-stone-200 hover:border-stone-300"}`
        }
      >
        <HoursField
          value={dayText[key] ?? ""}
          onChange={(value) => setDayText((current) => ({ ...current, [key]: value }))}
          onFocus={() => {
            setEditingKey(key);
            pickCell(category.id, day.date);
          }}
          onBlur={() => saveDayField(category.id, day.date)}
          max={24}
          // A day with blocks but nothing typed shows the scheduled hours in gray
          placeholder={scheduledAt(key) > 0 ? num(scheduledAt(key)) : "–"}
          label={`${category.name}, ${day.label}: hours planned`}
          status={dayStatus[key]}
          size={inList ? "large" : "compact"}
        />
        <DayNote kind={kind} scheduled={scheduledAt(key)} done={actualAt(key)} />
      </div>
    );
  }

  // A day's total for the rows showing: real hours done for past days and today (overlapping
  // events count once), hours planned for later days
  function dayTotal(day: GridDay) {
    const future = kindOf(day.date) === "future";
    if (future) {
      const total = shownCategories.reduce((sum, category) => sum + plannedAt(cellKey(category.id, day.date)), 0);
      return { future, total };
    }
    const total = clockHours(
      doneIntervals.filter((interval) => shownIds.has(interval.categoryId)),
      day.startMs,
      day.endMs
    );
    return { future, total };
  }

  // The Total row's week: real hours for the rows showing (overlapping events count once)
  const shownDone = clockHours(
    doneIntervals.filter((interval) => shownIds.has(interval.categoryId)),
    weekStartMs,
    weekEndMs
  );

  const weekStillOpen = days[days.length - 1].date >= today;

  // The day card's summary line, for the rows showing. Today: done so far, and what's planned
  // but not done yet. A later day: what's planned. A past day: done, and what was planned.
  function daySummary(day: GridDay) {
    const kind = kindOf(day.date);
    const planned = shownCategories.reduce((sum, category) => sum + plannedAt(cellKey(category.id, day.date)), 0);
    if (kind === "future") {
      return planned > 0 ? `${formatHours(planned)} planned` : null;
    }
    const doneUntil = kind === "today" && nowMinutes !== null ? day.startMs + nowMinutes * 60_000 : day.endMs;
    const done = clockHours(
      doneIntervals.filter((interval) => shownIds.has(interval.categoryId)),
      day.startMs,
      doneUntil
    );
    if (kind === "today") {
      // Each category's plan for today, less what it's done so far
      const left = shownCategories.reduce((sum, category) => {
        const key = cellKey(category.id, day.date);
        return sum + Math.max(0, plannedAt(key) - actualAt(key));
      }, 0);
      const parts = [`${formatHours(done)} done`];
      if (left >= 0.01) {
        parts.push(`${formatHours(left)} more planned today`);
      }
      return parts.join(" · ");
    }
    if (done === 0 && planned === 0) {
      return null;
    }
    return planned > 0 ? `${formatHours(done)} done, ${formatHours(planned)} was planned` : `${formatHours(done)} done`;
  }
  const selectedSummary = daySummary(selectedDay);

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <CalendarSidebar
        groups={groups}
        hidden={hidden}
        onToggle={toggle}
        timeZone={timeZone}
        today={today}
        miniMonth={{ initialMonth: days[3].date.slice(0, 7), selected: days.map((day) => day.date) }}
        goals={{ goals, weekStart, weekStillOpen }}
        showLegend={false}
      />

      <div className="@container min-w-0">
        {/* The picked day: a timeline of what happened, and a line per category under it */}
        <section
          ref={dayCardRef}
          className="z-20 rounded-xl border border-stone-200 bg-white p-4 sm:p-5 @min-[51rem]:sticky @min-[51rem]:top-0"
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-semibold">
              {selectedDay.date === today ? `Today, ${selectedDay.weekday} ${selectedDay.dayNumber}` : selectedDay.label}
            </h2>
            <div className="flex shrink-0 items-center gap-3">
              <Link
                href={`/budget?view=calendar&week=${selectedDay.date}`}
                className="text-sm font-medium text-accent hover:underline"
              >
                Open in calendar
              </Link>
              {canAdd && (
                <button type="button" onClick={addToDay} className={buttonClasses("secondary", "sm")}>
                  + Add
                </button>
              )}
            </div>
          </div>
          {selectedSummary && <p className="mt-0.5 text-sm text-stone-500">{selectedSummary}</p>}
          <DayRecord
            day={selectedDay}
            kind={kindOf(selectedDay.date)}
            nowMinutes={selectedDay.date === today ? nowMinutes : null}
            blocks={blocks.filter((block) => !hidden.has(block.categoryId ?? UNCATEGORIZED))}
            categories={shownCategories}
            plannedOf={(categoryId) => plannedAt(cellKey(categoryId, selectedDay.date))}
            weekOf={goalOf}
            timeZone={timeZone}
          />
        </section>

        {/* Wide: all 7 days as columns */}
        <div className="hidden @min-[51rem]:block">
          <p className="mt-6 text-sm text-stone-600">
            Type the hours you plan for each day; they save on their own. Click any day or cell to see that day above.
          </p>

          <div className="mt-3 rounded-xl border border-stone-200 bg-white px-4 pb-4">
            {/* The column headers stay put while you scroll, just under the day card */}
            <div
              style={{ top: dayCardHeight }}
              className="sticky z-10 -mx-4 rounded-t-xl border-b border-stone-200 bg-stone-100 px-4 pt-3"
            >
              <div style={{ gridTemplateColumns: COLUMNS }} className="grid items-center gap-2 pb-2 text-sm text-stone-500">
                <span />
                <span className="pl-1">Week</span>
                {days.map((day) => (
                  // Shows this day in the day card above
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => pickDay(day.date)}
                    aria-pressed={day.date === selectedDate}
                    title={`See ${day.label} above`}
                    className={`rounded-md py-1.5 text-center text-base font-medium transition-colors ${
                      // Outlined only when the day was picked here (a clicked cell has its own outline)
                      day.date === selectedDate && pickedKey === null
                        ? "bg-accent-soft font-semibold text-accent ring-1 ring-accent/40"
                        : day.date === today
                          ? "font-semibold text-accent hover:bg-stone-200/70"
                          : "text-stone-600 hover:bg-stone-200/70"
                    }`}
                  >
                    {day.weekday} {day.dayNumber}
                  </button>
                ))}
              </div>
            </div>

            {shownGroups.map((group) => (
              <div key={group.id} className="border-t border-stone-100 pt-2">
                <p className="px-1 pt-1 font-semibold">{group.name}</p>
                {group.categories.map((category) => (
                  <div key={category.id} style={{ gridTemplateColumns: COLUMNS }} className="grid items-center gap-2 py-2">
                    <span className="flex items-center gap-2.5 px-1 text-base">
                      <span className="size-3.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                      <span className="truncate">{category.name}</span>
                    </span>
                    <span className="pl-1 text-sm tabular-nums">{weekNumbers(category)}</span>
                    {days.map((day) => dayCell(category, day, cellKey(category.id, day.date) === pickedKey))}
                  </div>
                ))}
              </div>
            ))}

            {/* Totals per day, for the rows showing */}
            <div style={{ gridTemplateColumns: COLUMNS }} className="grid items-center gap-2 border-t border-stone-200 pt-2 text-sm font-semibold">
              <span className="px-1">Total</span>
              <span className="pl-1 tabular-nums">{shownDone > 0 ? formatHours(shownDone) : "–"}</span>
              {days.map((day) => {
                const { future, total } = dayTotal(day);
                return (
                  <span key={day.date} className={`py-1 text-center tabular-nums ${future ? "font-normal text-stone-400" : ""}`}>
                    {total > 0 ? formatHours(total) : "–"}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Narrow (phones): pick a day, then each row shows that day */}
        <div className="@min-[51rem]:hidden">
          <div className="mt-4 grid grid-cols-7 gap-1" role="tablist" aria-label="Choose a day">
            {days.map((day) => {
              const isSelected = day.date === selectedDate;
              const isToday = day.date === today;
              return (
                <button
                  key={day.date}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => pickDay(day.date)}
                  className={`rounded-lg border py-1.5 text-center ${
                    isSelected ? "border-accent bg-accent-soft" : "border-transparent hover:bg-stone-100"
                  }`}
                >
                  <span className="block text-[11px] text-stone-400">{day.weekday.slice(0, 1)}</span>
                  <span className={`block text-sm font-medium tabular-nums ${isSelected || isToday ? "text-accent" : ""}`}>
                    {day.dayNumber}
                  </span>
                  <span className={`mx-auto mt-0.5 block size-1 rounded-full ${isToday ? "bg-accent" : ""}`} />
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-stone-500">
            {kindOf(selectedDay.date) === "past"
              ? `${selectedDay.label}: done, and what was planned.`
              : `${kindOf(selectedDay.date) === "today" ? "Today" : selectedDay.label}: type the hours you plan.`}
          </p>

          <div className="mt-2 rounded-xl border border-stone-200 bg-white px-4 pb-2">
            {shownGroups.map((group) => (
              <div key={group.id}>
                <p className="pt-3 text-xs font-semibold text-stone-500">{group.name}</p>
                {group.categories.map((category) => (
                  <div
                    key={category.id}
                    className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3 border-b border-stone-100 py-2 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
                        <span className="truncate">{category.name}</span>
                      </div>
                      <p className="mt-0.5 pl-4.5 text-xs tabular-nums">{weekNumbers(category)}</p>
                    </div>
                    {dayCell(category, selectedDay, false, true)}
                  </div>
                ))}
              </div>
            ))}
            {(() => {
              const { future, total } = dayTotal(selectedDay);
              return (
                <p className="flex justify-between border-t border-stone-200 pt-2 text-sm font-semibold">
                  <span>{future ? "Planned" : "Done"} this day</span>
                  <span className="tabular-nums">{total > 0 ? formatHours(total) : "–"}</span>
                </p>
              );
            })()}
          </div>
        </div>
      </div>

      {draft && (
        <PlanBlockDialog
          draft={draft}
          days={days.map((day) => ({ date: day.date, label: day.label }))}
          groups={groups}
          timeZone={timeZone}
          canPlan={canAddBlocks}
          canLog={canLog}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}

// Show "Saved" for a moment, then clear it
function clearSavedLater(
  setStatus: (update: (current: Record<string, SaveStatus>) => Record<string, SaveStatus>) => void,
  key: string
) {
  setTimeout(() => {
    setStatus((current) => {
      if (current[key] !== "saved") {
        return current;
      }
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, 2000);
}

type HoursFieldProps = {
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  max: number;
  placeholder: string;
  label: string;
  status?: SaveStatus;
  size?: "compact" | "large";
};

// A number field for hours that saves when it loses focus (Enter does the same)
function HoursField({
  value,
  onChange,
  onFocus,
  onBlur,
  max,
  placeholder,
  label,
  status,
  size,
}: HoursFieldProps) {
  return (
    <div className="relative w-full">
      <input
        // Text, not a number field: a number field changes its value when you scroll over it.
        // inputMode still brings up the number keypad on phones.
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
        maxLength={5}
        placeholder={placeholder}
        aria-label={label}
        className={`w-full appearance-none rounded-md border bg-white text-right font-medium tabular-nums outline-none [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none placeholder:font-normal placeholder:text-stone-400 focus:bg-white focus:ring-2 focus:ring-accent/30 ${
          // Large is 16px text: smaller makes phones zoom in on the field
          size === "large" ? "py-2 pl-2 pr-6 text-base" : size === "compact" ? "py-0.5 pl-1 pr-4 text-sm" : "py-1 pl-2 pr-5 text-sm"
        } ${
          status === "error" ? "border-red-400" : "border-stone-200"
        }`}
      />
      <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">
        h
      </span>
      {/* Day fields have a note under them instead; their red border shows a failed save */}
      {status && !size && (
        <span
          className={`absolute -bottom-3.5 right-0 text-[10px] ${status === "error" ? "text-red-600" : "text-stone-400"}`}
        >
          {status === "saving" ? "Saving" : status === "saved" ? "Saved" : "Not saved"}
        </span>
      )}
    </div>
  );
}

// The small line under a typed day: what's done (today), or how much is on the Plan calendar
function DayNote({ kind, scheduled, done }: { kind: "today" | "future"; scheduled: number; done: number }) {
  let text = "";
  let tone = "text-stone-400";

  if (kind === "today" && done > 0) {
    text = `${num(done)}h done`;
    tone = "text-accent";
  } else if (scheduled > 0) {
    text = `${num(scheduled)}h planned`;
  }

  // Always takes one line (even when empty), so the field above never moves
  return (
    <span className={`block h-3.5 max-w-full truncate text-center text-[11px] leading-3.5 ${tone}`}>{text}</span>
  );
}

// A past day for one category, in words: done, compared with the plan if there was one.
// If this day took the week past its goal, it says so: "over limit" for an "at most"
// goal, "extra" for an "at least" one. Clicking it shows its day in the day card.
function PastCell({
  onPick,
  label,
  done,
  planned,
  goal,
  direction,
  doneBefore,
  picked,
}: {
  // Picks this cell's day for the day card
  onPick: () => void;
  label: string;
  // Its day is the one in the day card
  picked?: boolean;
  done: number;
  planned: number;
  // The week's goal (null when there isn't one), its direction, and what was done earlier this week
  goal: number | null;
  direction: GoalDirection;
  doneBefore: number;
}) {
  const main = done > 0 ? `${num(done)}h` : "–";
  let mainTone = done > 0 ? "text-stone-900" : "text-stone-300";
  let note: { text: string; tone: string } | null = null;
  // The day's plan, when there was one: shown as "done / plan"
  let plan: string | null = null;

  const doneAfter = doneBefore + done;
  const wentPast = goal !== null && done > 0 && doneAfter > goal;
  const pastBy = goal === null ? 0 : doneBefore >= goal ? done : doneAfter - goal;

  if (wentPast && direction === "at_most") {
    // Over a limit comes first: it's the thing to notice
    note = { text: doneBefore >= goal! ? "over limit" : `+${num(pastBy)}h over`, tone: "text-stone-500" };
  } else if (planned > 0) {
    // "done / planned", with the plan quieter
    plan = num(planned);
    mainTone = "text-stone-900";
    note =
      done >= planned
        ? { text: "done", tone: "text-accent" }
        : { text: `${num(planned - done)}h missed`, tone: "text-stone-500" };
  } else if (wentPast) {
    note = { text: doneBefore >= goal! ? "extra" : `+${num(pastBy)}h extra`, tone: "text-stone-500" };
  } else if (goal !== null && goal > 0 && done > 0 && doneAfter === goal) {
    note = { text: "goal met", tone: "text-accent" };
  }

  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={`${label}: ${plan ? `${num(done)} of ${plan}h` : main}${note ? `, ${note.text}` : ""}. Show this day above.`}
      // Past days are plain text, with no box: only the days you type into have one
      className={`flex h-16 w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-center tabular-nums leading-tight transition-colors hover:bg-stone-100 ${
        picked ? "ring-1 ring-accent/40" : ""
      }`}
    >
      <span className={`whitespace-nowrap text-sm ${mainTone}`}>
        {plan ? (
          <>
            {num(done)} <span className="text-stone-400">/ {plan}</span>
          </>
        ) : (
          main
        )}
      </span>
      {note && <span className={`block max-w-full truncate text-[11px] leading-3.5 ${note.tone}`}>{note.text}</span>}
    </button>
  );
}