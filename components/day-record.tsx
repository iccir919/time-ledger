import Link from "next/link";
import { clockHours } from "@/lib/clock-time";
import { directionOf, type GoalDirection } from "@/lib/goals";
import { formatHours } from "@/lib/hours";

const UNCATEGORIZED_COLOR = "#a8a29e";
const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 22;

type Block = {
  id: string;
  title: string;
  categoryId: string | null;
  kind: "tracked" | "plan";
  startMs: number;
  endMs: number;
};

type Category = { id: string; name: string; color: string };

type DayRecordProps = {
  day: { date: string; startMs: number; endMs: number };
  // "past", "today" or "future", next to today
  kind: "past" | "today" | "future";
  // Minutes since midnight now, for today
  nowMinutes: number | null;
  blocks: Block[];
  categories: Category[];
  // The day's plan for a category (typed in the Grid, or its Plan blocks if more)
  plannedOf: (categoryId: string) => number;
  // A category's weekly goal and the week's done hours, to flag a limit that's been passed
  weekOf: (categoryId: string) => { goal: number | null; direction: GoalDirection; done: number };
  timeZone: string;
};

// The Plan grid's day card body: one timeline of what actually happened that day (colored by
// category, up to now; nothing planned on it), and under it a legend with a line per category:
// done, planned, and a short note on what's left or how it went.
export default function DayRecord({
  day,
  kind,
  nowMinutes,
  blocks,
  categories,
  plannedOf,
  weekOf,
  timeZone,
}: DayRecordProps) {
  // What's happened is everything up to now: all of a past day, none of a later one
  const doneUntil =
    kind === "past" ? day.endMs : kind === "future" ? day.startMs : day.startMs + (nowMinutes ?? 0) * 60_000;
  const toMinutes = (ms: number) => (ms - day.startMs) / 60_000;

  // The timeline's pieces: calendar events, cut off at now
  const pieces = blocks
    .filter((block) => block.kind === "tracked")
    .map((block) => ({
      block,
      start: toMinutes(Math.max(block.startMs, day.startMs)),
      end: toMinutes(Math.min(block.endMs, doneUntil)),
    }))
    .filter((piece) => piece.end > piece.start)
    .sort((a, b) => a.start - b.start);

  // Overlapping events share the track's height: each takes the first free lane
  const laneEnds: number[] = [];
  const placed = pieces.map((piece) => {
    let lane = laneEnds.findIndex((end) => end <= piece.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(piece.end);
    } else {
      laneEnds[lane] = piece.end;
    }
    return { ...piece, lane };
  });
  const lanes = Math.max(1, laneEnds.length);

  // 8 AM to 10 PM, stretched to whole hours if something happened earlier or later
  const startHour = Math.min(DEFAULT_START_HOUR, ...pieces.map((p) => Math.floor(p.start / 60)));
  const endHour = Math.max(DEFAULT_END_HOUR, ...pieces.map((p) => Math.ceil(p.end / 60)));
  const span = (endHour - startHour) * 60;
  const percent = (minutes: number) => `${((minutes - startHour * 60) / span) * 100}%`;
  const step = endHour - startHour > 16 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = startHour; hour <= endHour; hour += step) {
    ticks.push(hour);
  }
  const hourLabel = (hour: number) => `${((hour + 11) % 12) + 1}${hour < 12 || hour === 24 ? "a" : "p"}`;
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const colorOf = new Map(categories.map((category) => [category.id, category.color]));
  const showNow = kind === "today" && nowMinutes !== null && nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60;

  // The legend: every category with time done, planned, or on a calendar later that day
  const legend = [...categories, { id: null as string | null, name: "Uncategorized", color: UNCATEGORIZED_COLOR }]
    .map((category) => {
      const own = blocks.filter((block) => (block.categoryId ?? null) === category.id);
      const done = clockHours(
        own.filter((block) => block.kind === "tracked"),
        day.startMs,
        doneUntil
      );
      const planned = category.id ? plannedOf(category.id) : 0;
      // Still to come on a calendar that day (later events and Plan blocks), and when it starts
      const later = own.filter((block) => block.endMs > doneUntil && block.startMs < day.endMs);
      const onCalendar = kind === "past" ? 0 : clockHours(later, doneUntil, day.endMs);
      const nextStart = later.length > 0 ? Math.max(doneUntil, Math.min(...later.map((block) => block.startMs))) : null;
      return { ...category, done, planned, onCalendar, nextStart };
    })
    .filter((row) => row.done >= 0.01 || row.planned >= 0.01 || row.onCalendar >= 0.01);

  function note(row: (typeof legend)[number]) {
    if (row.id === null) {
      return (
        <Link href="/inbox" className="text-accent hover:underline">
          Sort in Inbox
        </Link>
      );
    }
    // A weekly limit that's been passed comes first: it's the thing to notice
    const week = weekOf(row.id);
    if (week.goal !== null && directionOf(week.goal, week.direction) === "at_most" && week.done > week.goal) {
      return <span>{formatHours(week.done - week.goal)} over the weekly limit</span>;
    }
    const at = row.nextStart !== null ? `at ${timeFormat.format(row.nextStart)}` : "";
    if (row.planned < 0.01) {
      if (row.onCalendar >= 0.01 && row.done < 0.01) {
        return <span>On your calendar {at}</span>;
      }
      return <span>Not planned</span>;
    }
    if (row.done >= row.planned - 0.01) {
      return <span>{row.done > row.planned + 0.01 ? `${formatHours(row.done - row.planned)} over plan` : "Done"}</span>;
    }
    const left = row.planned - row.done;
    if (kind === "past") {
      return <span>{formatHours(left)} missed</span>;
    }
    if (row.onCalendar >= left - 0.01) {
      return <span>{formatHours(left)} left, on your calendar {at}</span>;
    }
    if (row.onCalendar >= 0.01) {
      return (
        <span>
          {formatHours(left)} left · {formatHours(row.onCalendar)} on your calendar {at}
        </span>
      );
    }
    return <span>{formatHours(left)} left · not on your calendar</span>;
  }

  return (
    <div className="mt-4">
      {/* The timeline: what happened, in category colors */}
      <div className="relative h-6 rounded bg-stone-100">
        {placed.map(({ block, start, end, lane }) => {
          const label = `${block.title} · ${timeFormat.format(block.startMs)} to ${timeFormat.format(block.endMs)}`;
          return (
            <span
              key={`${block.id}-${start}`}
              title={label}
              aria-label={label}
              className="absolute rounded-sm"
              style={{
                left: percent(start),
                width: `max(${((end - start) / span) * 100}%, 3px)`,
                top: `calc(${(lane / lanes) * 100}% + 2px)`,
                height: `calc(${100 / lanes}% - 4px)`,
                backgroundColor: block.categoryId ? (colorOf.get(block.categoryId) ?? UNCATEGORIZED_COLOR) : UNCATEGORIZED_COLOR,
              }}
            />
          );
        })}
        {pieces.length === 0 && (
          <span className="absolute inset-0 flex items-center justify-center text-xs text-stone-400">
            {kind === "future" ? "Hasn't happened yet" : "Nothing done yet"}
          </span>
        )}
        {showNow && (
          <span
            className="pointer-events-none absolute -inset-y-1 border-l-[1.5px] border-red-500"
            style={{ left: percent(nowMinutes!) }}
          />
        )}
      </div>
      <div className="relative mt-1 h-4 text-[10px] text-stone-400">
        {ticks.map((hour) => (
          <span key={hour} className="absolute -translate-x-1/2" style={{ left: percent(hour * 60) }}>
            {hourLabel(hour)}
          </span>
        ))}
      </div>

      {/* The legend: a line per category */}
      {legend.length > 0 && (
        <div className="mt-3 text-sm">
          <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_4rem] gap-3 pb-1 text-[11px] text-stone-400 sm:grid-cols-[minmax(0,9rem)_4rem_4.5rem_minmax(0,1fr)]">
            <span>Category</span>
            <span className="text-right">Done</span>
            <span className="text-right">Planned</span>
            <span className="hidden sm:block" />
          </div>
          <ul>
            {legend.map((row) => (
              <li
                key={row.id ?? "uncategorized"}
                // Phones: the note goes on its own line under the numbers
                className="grid grid-cols-[minmax(0,1fr)_3.5rem_4rem] items-center gap-x-3 gap-y-0.5 border-t border-stone-100 py-2 sm:grid-cols-[minmax(0,9rem)_4rem_4.5rem_minmax(0,1fr)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                  <span className={`truncate ${row.id ? "" : "text-stone-500"}`}>{row.name}</span>
                </span>
                <span className="text-right tabular-nums">{row.done >= 0.01 ? formatHours(row.done) : "0h"}</span>
                <span className="text-right tabular-nums text-stone-500">
                  {row.planned >= 0.01 ? formatHours(row.planned) : "–"}
                </span>
                <span className="col-span-3 min-w-0 truncate pl-4.5 text-xs text-stone-500 sm:col-span-1 sm:pl-0">
                  {note(row)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
