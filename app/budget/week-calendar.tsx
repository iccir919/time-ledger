"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import EventDetailsDialog from "./event-details-dialog";
import { ConfirmControls, SETTLED_MS } from "@/components/confirm-plan";
import type { ToConfirm } from "@/lib/plan-confirm";
import PlanBlockDialog, { type BlockDraft } from "./plan-block-dialog";

export type ColoredCategoryGroup = {
  id: string;
  name: string;
  categories: { id: string; name: string; color: string }[];
};

// A week view (or a single day): one column per day, hours down the side.
// Each day is split in two: plan blocks on the left, tracked events on the right.
// Clicking an empty spot opens a popup to add a plan block there;
// clicking a plan block opens the same popup to edit or delete it.

// Tall enough that a 15-minute block (12px) fits one line of text, like Google Calendar
const HOUR_HEIGHT = 48; // pixels per hour
const DAY_HEIGHT = HOUR_HEIGHT * 24;
const MIN_BLOCK_HEIGHT = 12; // so very short events stay visible (a 15-minute block's height)

export type CalendarBlock = {
  id: string;
  kind: "plan" | "tracked";
  title: string;
  color: string;
  // null for events without a category and plan blocks that don't match one
  categoryId: string | null;
  startMs: number;
  endMs: number;
  // What the edit popup starts with: plan blocks, and done time logged in the app
  draft?: BlockDraft;
  // Events from the user's other calendars: what the read-only details window shows
  details?: EventDetails;
};

export type EventDetails = {
  // The app's own ID for the event (events.id)
  eventId: string;
  calendarName: string;
};

export type CalendarDay = {
  date: string;
  weekday: string;
  dayNumber: string;
  // e.g. "Tue, Nov 24", for the popup's day picker
  label: string;
  startMs: number;
  endMs: number;
};

type PlacedBlock = CalendarBlock & {
  // The block's real start and end, before being cut to the day
  originalStartMs: number;
  originalEndMs: number;
  top: number;
  height: number;
  column: number;
  columns: number;
};

type WeekCalendarProps = {
  days: CalendarDay[];
  today: string;
  // The 3 days a phone shows
  mobileDates: string[];
  // Minutes since midnight today, for the "now" line; null when today isn't shown
  nowMinutes: number | null;
  blocks: CalendarBlock[];
  // Adding blocks needs a Plan calendar
  canAddBlocks: boolean;
  // There's a Log calendar to log done time to (and edit time logged in the app)
  canLog?: boolean;
  groups: ColoredCategoryGroup[];
  timeZone: string;
  // When set, the calendar is this tall (pixels, or a CSS length like "70vh") and scrolls,
  // starting just before now
  scrollHeight?: number | string;
  // Makes the day headers links, e.g. the dashboard's day opens Plan → Calendar
  headerHref?: string;
  // Shown above the calendar, in its column (the Plan page's "Needs a time this week")
  above?: ReactNode;
  // Something to show under each day's name in the header, keyed by date (Week's calendar puts
  // the day's hours there)
  dayExtras?: Record<string, ReactNode>;
  // Put the "Add time" button above the calendar instead of below (Day does)
  addOnTop?: boolean;
  // Plan blocks whose time passed and that still need Done or Didn't happen: tapping one
  // offers those instead of the edit popup
  toConfirm?: ToConfirm[];
};

// Place one day's blocks: cut them to the day, then put overlapping blocks side by side
function layoutDay(blocks: CalendarBlock[], day: CalendarDay): PlacedBlock[] {
  const pieces = blocks
    .filter((block) => block.startMs < day.endMs && block.endMs > day.startMs)
    .map((block) => ({
      ...block,
      originalStartMs: block.startMs,
      originalEndMs: block.endMs,
      startMs: Math.max(block.startMs, day.startMs),
      endMs: Math.min(block.endMs, day.endMs),
    }))
    .sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs);

  // Each block takes the first column that's free when it starts. Blocks are drawn at their
  // real length, so only one under 15 minutes (drawn at 15) can reach past its end time: it
  // counts as ending where it's drawn, so the next block isn't placed on top of it.
  const MIN_BLOCK_MS = (MIN_BLOCK_HEIGHT / HOUR_HEIGHT) * 3_600_000;
  const columnEnds: number[] = [];
  const placed = pieces.map((piece) => {
    const drawnEnd = piece.startMs + Math.max(piece.endMs - piece.startMs, MIN_BLOCK_MS);
    let column = columnEnds.findIndex((end) => end <= piece.startMs);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(drawnEnd);
    } else {
      columnEnds[column] = drawnEnd;
    }

    return {
      ...piece,
      top: ((piece.startMs - day.startMs) / 3_600_000) * HOUR_HEIGHT,
      height: Math.max(((piece.endMs - piece.startMs) / 3_600_000) * HOUR_HEIGHT, MIN_BLOCK_HEIGHT),
      column,
      columns: 1,
    };
  });

  // Keep it simple: every block that day shares the same column width
  return placed.map((block) => ({ ...block, columns: columnEnds.length }));
}

// 570 minutes -> "09:30"
function toTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// A one-hour draft starting at the given minute of the day.
// A late start like 23:30 ends at 00:30, which the popup reads as the next day.
export function draftAt(date: string, startMinutes: number): BlockDraft {
  const start = Math.min(startMinutes, 23 * 60 + 30);
  return { date, start: toTime(start), end: toTime((start + 60) % (24 * 60)) };
}

function hourLabel(hour: number) {
  if (hour === 0) {
    return "";
  }
  const suffix = hour < 12 ? "AM" : "PM";
  const twelveHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelveHour} ${suffix}`;
}

// Blocks at least this tall have room for a second line with their times. Shorter ones
// (under about 30 minutes) get one line instead: "Coding, 2 PM".
const TIME_LINE_MIN_HEIGHT = 26;

type LaneProps = {
  blocks: PlacedBlock[];
  // Plan blocks on the left half, tracked events on the right, or one lane the full width
  side: "left" | "right" | "full";
  // Formats a block's times, e.g. "9:00 – 10:30 AM"
  timeRange: (startMs: number, endMs: number) => string;
  // Formats a start time short, e.g. "2 PM" or "2:15 PM", for one-line blocks
  startTime: (ms: number) => string;
  // Called when a block with a draft is clicked; leave out to make blocks read-only
  onEdit?: (draft: BlockDraft) => void;
  // Called when a block with details (an event from another calendar) is clicked
  onDetails?: (block: PlacedBlock) => void;
};

// One half of a day column: plan blocks left, tracked events right. Without a Plan
// calendar, tracked events take the whole column.
function Lane({ blocks, side, timeRange, startTime, onEdit, onDetails }: LaneProps) {
  const position = {
    left: "left-0.5 right-1/2 pr-px",
    right: "left-1/2 right-0.5 pl-px",
    full: "left-0.5 right-0.5",
  };
  return (
    <div className={`absolute inset-y-0 ${position[side]}`}>
      {blocks.map((block) => {
        const width = 100 / block.columns;
        const isPlan = block.kind === "plan";
        const draft = block.draft;
        const handleClick =
          onEdit && draft
            ? () => onEdit(draft)
            : onDetails && block.details
              ? () => onDetails(block)
              : undefined;
        // The block's own times (not cut to the day), e.g. "11:00 PM – 7:00 AM"
        const times = timeRange(block.originalStartMs, block.originalEndMs);

        return (
          <div
            key={block.id}
            data-block
            title={`${block.title}, ${times}`}
            onClick={handleClick}
            className={`absolute overflow-hidden rounded px-1 text-[10px] leading-tight ${block.height >= TIME_LINE_MIN_HEIGHT ? "py-0.5" : ""} ${handleClick ? "cursor-pointer hover:brightness-95" : "cursor-default"}`}
            style={{
              top: block.top,
              height: block.height,
              left: `${block.column * width}%`,
              width: `${width}%`,
              // Plan blocks: light tint with a dashed border. Tracked: solid color.
              backgroundColor: isPlan ? `${block.color}1f` : block.color,
              border: `1px ${isPlan ? "dashed" : "solid"} ${block.color}`,
              color: isPlan ? "#292524" : "#ffffff",
            }}
          >
            {block.height >= TIME_LINE_MIN_HEIGHT ? (
              <>
                <div className="truncate font-medium">{block.title}</div>
                <div className="truncate opacity-75">{times}</div>
              </>
            ) : (
              <div className="-mt-px truncate leading-[11px]">
                <span className="font-medium">{block.title}</span>
                <span className="opacity-75">, {startTime(block.originalStartMs)}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function WeekCalendar({
  days,
  today,
  mobileDates,
  nowMinutes,
  blocks,
  canAddBlocks,
  canLog = false,
  groups,
  timeZone,
  scrollHeight,
  headerHref,
  above,
  dayExtras,
  addOnTop = false,
  toConfirm = [],
}: WeekCalendarProps) {
  // Adding works when there's somewhere to write: the Plan calendar, the Log calendar, or both
  const canAdd = canAddBlocks || canLog;
  const planBlocks = blocks.filter((block) => block.kind === "plan");
  // The plan half only when there's a Plan calendar to add to, or blocks to show
  const showPlanLane = canAddBlocks || planBlocks.length > 0;
  const trackedBlocks = blocks.filter((block) => block.kind === "tracked");
  const hours = Array.from({ length: 24 }, (_, hour) => hour);

  // "9:00 – 10:30 AM" in the user's time zone
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  // Swap the thin and narrow spaces Intl uses for normal ones: the server (Node) and the
  // browser don't always agree on them, which breaks hydration
  const timeRange = (startMs: number, endMs: number) =>
    timeFormat.formatRange(startMs, endMs).replace(/[\u2009\u202f]/g, " ");
  // "2 PM", "2:15 PM"
  const startTime = (ms: number) =>
    timeFormat.format(ms).replace(/[\u2009\u202f]/g, " ").replace(":00", "");

  // Phones show 3 days; wider screens show all 7. A single day (the dashboard) is one column.
  // Tapping a day in the strip above shows it with a day on each side (kept inside the week).
  const isSingleDay = days.length === 1;
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const pickedIndex = pickedDate ? days.findIndex((day) => day.date === pickedDate) : -1;
  const phoneDates =
    // Back to the default 3 after moving to another week
    pickedIndex === -1
      ? mobileDates
      : days
          .slice(
            Math.min(Math.max(pickedIndex - 1, 0), Math.max(days.length - 3, 0)),
            Math.min(Math.max(pickedIndex - 1, 0), Math.max(days.length - 3, 0)) + 3
          )
          .map((day) => day.date);
  const dayClass = (date: string) => (phoneDates.includes(date) ? "" : "hidden md:block");
  const gridColumns = isSingleDay
    ? "grid-cols-[3.5rem_1fr]"
    : "grid-cols-[3rem_repeat(3,1fr)] md:grid-cols-[3.5rem_repeat(7,1fr)]";

  // In a scrolling calendar, start an hour before now (or at 8 AM on other days). Only once,
  // so a refresh doesn't jump away from where the user scrolled.
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!scrollHeight || scrolled.current) {
      return;
    }
    scrolled.current = true;
    // Wait a frame so the calendar has its final size before scrolling it
    const frame = requestAnimationFrame(() => {
      if (scrollRef.current) {
        const startMinutes = (nowMinutes ?? 9 * 60) - 60;
        scrollRef.current.scrollTop = Math.max(0, (startMinutes / 60) * HOUR_HEIGHT);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollHeight, nowMinutes]);

  // The block being added or edited, or null when the popup is closed
  const [draft, setDraft] = useState<BlockDraft | null>(null);
  const closeDialog = useCallback(() => setDraft(null), []);
  // The event from another calendar whose details window is open
  const [detailsBlock, setDetailsBlock] = useState<PlacedBlock | null>(null);
  const closeDetails = useCallback(() => setDetailsBlock(null), []);

  // A passed Plan block still to confirm, opened by tapping it; with its draft, so "Edit block"
  // can still open the edit popup. Closes a few seconds after it's confirmed.
  const confirmById = new Map(toConfirm.map((block) => [block.id, block]));
  const [confirming, setConfirming] = useState<{ block: ToConfirm; draft: BlockDraft } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!confirmed) {
      return;
    }
    const timer = setTimeout(() => {
      setConfirming(null);
      setConfirmed(false);
    }, SETTLED_MS);
    return () => clearTimeout(timer);
  }, [confirmed]);
  const openPlanBlock = (planDraft: BlockDraft) => {
    const block = planDraft.blockId ? confirmById.get(planDraft.blockId) : undefined;
    if (block) {
      setConfirmed(false);
      setConfirming({ block, draft: planDraft });
    } else {
      setDraft(planDraft);
    }
  };
  // "Fri, Nov 27", for the details window
  const detailsDayFormat = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });

  // Clicking an empty spot in a day: start a draft at that time, rounded down to 30 minutes
  function handleDayClick(event: MouseEvent<HTMLDivElement>, day: CalendarDay) {
    if (!canAdd || (event.target as HTMLElement).closest("[data-block]")) {
      return;
    }
    const top = event.currentTarget.getBoundingClientRect().top;
    const minutes = ((event.clientY - top) / HOUR_HEIGHT) * 60;
    setDraft(draftAt(day.date, Math.floor(minutes / 30) * 30));
  }

  // The "Add time" / "+ Add" button: today if it's in this week (next full hour), otherwise Monday 9 AM
  function openFromButton() {
    const isTodayShown = days.some((day) => day.date === today);
    if (isTodayShown && nowMinutes !== null) {
      setDraft(draftAt(today, Math.ceil(nowMinutes / 60) * 60));
    } else {
      setDraft(draftAt(days[0].date, 9 * 60));
    }
  }

  return (
    <div>
      <div className="min-w-0">
      {above}
      {canAdd && addOnTop && (
        <button
          type="button"
          onClick={openFromButton}
          className="mb-3 w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
        >
          Add time
        </button>
      )}
      {/* Phones: the whole week as a strip; the 3 days showing are marked */}
      {!isSingleDay && (
        <div className="mb-3 grid grid-cols-7 gap-1 md:hidden">
          {days.map((day) => {
            const showing = phoneDates.includes(day.date);
            const isToday = day.date === today;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => setPickedDate(day.date)}
                aria-pressed={showing}
                aria-label={day.label}
                className={`rounded-lg py-1.5 text-center transition-colors ${
                  showing ? "bg-white ring-1 ring-stone-200" : "hover:bg-stone-100"
                }`}
              >
                <span className="block text-[11px] text-stone-400">{day.weekday.slice(0, 1)}</span>
                <span className={`block text-sm font-medium tabular-nums ${isToday ? "text-accent" : ""}`}>
                  {day.dayNumber}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div
        ref={scrollRef}
        className={`overflow-x-auto rounded-xl border border-stone-200 bg-white ${scrollHeight ? "overflow-y-auto" : ""}`}
        style={scrollHeight ? { maxHeight: scrollHeight } : undefined}
      >
        <div className={isSingleDay ? "" : "md:min-w-[46rem]"}>
          {/* Day headers. They stay at the top while a scrolling calendar scrolls. */}
          <div className={`sticky top-0 z-20 grid ${gridColumns} border-b border-stone-200 bg-white text-xs text-stone-500`}>
            <span />
            {days.map((day) => (
              <div
                key={day.date}
                className={`py-2 text-center ${dayClass(day.date)} ${day.date === today ? "font-semibold text-accent" : ""}`}
              >
                {headerHref ? (
                  <Link href={headerHref} className="hover:underline">
                    {day.weekday} {day.dayNumber}
                  </Link>
                ) : (
                  <>
                    {day.weekday} {day.dayNumber}
                  </>
                )}
                {dayExtras?.[day.date]}
              </div>
            ))}
          </div>

          {/* Hours and days */}
          <div className={`grid ${gridColumns}`} style={{ height: DAY_HEIGHT }}>
            <div className="relative">
              {hours.map((hour) => (
                <span
                  key={hour}
                  className="absolute right-2 -translate-y-1/2 text-[10px] text-stone-400"
                  style={{ top: hour * HOUR_HEIGHT }}
                >
                  {hourLabel(hour)}
                </span>
              ))}
            </div>

            {days.map((day) => (
              <div
                key={day.date}
                onClick={(event) => handleDayClick(event, day)}
                className={`relative border-l border-stone-100 ${dayClass(day.date)} ${day.date === today ? "bg-accent-soft/30" : ""} ${canAdd ? "cursor-pointer" : ""}`}
              >
                {hours.map((hour) => (
                  <div
                    key={hour}
                    className="absolute inset-x-0 border-t border-stone-100"
                    style={{ top: hour * HOUR_HEIGHT }}
                  />
                ))}

                {showPlanLane && (
                  <Lane
                    blocks={layoutDay(planBlocks, day)}
                    side="left"
                    timeRange={timeRange}
                    startTime={startTime}
                    onEdit={canAddBlocks ? openPlanBlock : undefined}
                  />
                )}
                <Lane
                  blocks={layoutDay(trackedBlocks, day)}
                  side={showPlanLane ? "right" : "full"}
                  timeRange={timeRange}
                  startTime={startTime}
                  // Time logged in the app opens the edit popup; events from other calendars
                  // open the read-only details window
                  onEdit={canLog ? setDraft : undefined}
                  onDetails={setDetailsBlock}
                />

                {day.date === today && nowMinutes !== null && (
                  <div
                    className="absolute inset-x-0 z-10 border-t-2 border-red-400"
                    style={{ top: (nowMinutes / 60) * HOUR_HEIGHT }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      </div>

      {/* Below the calendar, full width, unless it's on top */}
      {canAdd && !addOnTop && (
        <div className="mt-3 flex justify-center gap-3">
          <button
            type="button"
            onClick={openFromButton}
            className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
          >
            Add time
          </button>
        </div>
      )}

      {detailsBlock?.details && (
        <EventDetailsDialog
          title={detailsBlock.title}
          when={`${detailsDayFormat.format(detailsBlock.originalStartMs)} · ${timeRange(
            detailsBlock.originalStartMs,
            detailsBlock.originalEndMs
          )}`}
          categoryId={detailsBlock.categoryId}
          details={detailsBlock.details}
          groups={groups}
          onClose={closeDetails}
        />
      )}

      {/* A passed Plan block: Done, Didn't happen or Change time, with a way to edit it instead */}
      {confirming && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/20 p-4 sm:items-center"
          onClick={() => setConfirming(null)}
        >
          <div
            role="dialog"
            aria-label={`Did ${confirming.block.title} happen?`}
            className="w-full max-w-sm rounded-xl border border-stone-200 bg-white p-4 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-sm">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: confirming.block.color }} />
              <span className="truncate font-medium">{confirming.block.title}</span>
              <span className="ml-auto shrink-0 tabular-nums text-stone-500">{confirming.block.label}</span>
              <button
                type="button"
                onClick={() => setConfirming(null)}
                aria-label="Close"
                className="ml-1 shrink-0 text-stone-400 hover:text-stone-700"
              >
                ×
              </button>
            </div>
            <div className="mt-3">
              <ConfirmControls
                key={confirming.block.id}
                block={confirming.block}
                onSettled={() => setConfirmed(true)}
                onUndone={() => setConfirmed(false)}
              />
            </div>
            {!confirmed && (
              <div className="mt-4 border-t border-stone-100 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(confirming.draft);
                    setConfirming(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 -ml-1.5 text-sm font-medium text-stone-600 hover:bg-stone-50 hover:text-stone-900"
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.5 2.5l3 3L6 13H3v-3z" />
                  </svg>
                  Edit Plan block
                </button>
              </div>
            )}
          </div>
        </div>
      )}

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
