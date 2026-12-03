import { calendarStyle } from "@/components/goal-meter";
import { formatHours } from "@/lib/hours";

// One line in the Today card's events list
export type DayEvent = {
  id: string;
  title: string;
  color: string;
  startMs: number;
  endMs: number;
  // Hours inside today
  hours: number;
  // done: finished; now: going on now; later: on a tracked calendar, not started yet;
  // planned: a block on the Plan calendar, not started yet
  status: "done" | "now" | "later" | "planned" | "confirm";
  // From the Plan calendar (its swatch is outlined, or dashed while it's to confirm)
  plan?: boolean;
  // Some of its done time is past the category's weekly limit
  over: boolean;
};

type DayEventsProps = {
  events: DayEvent[];
  timeZone: string;
};

// The Today card's list of the day's events, in time order: the time, the category color,
// the event's title, and how it stands. The one going on now is highlighted.
export default function DayEvents({ events, timeZone }: DayEventsProps) {
  const timeParts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  // "9 to 10 AM", "10:15 to 11 AM", or "11:30 AM to 1 PM" when the two halves differ
  const clock = (ms: number) => timeParts.format(ms).replace(":00", "");
  const range = (startMs: number, endMs: number) => {
    const start = clock(startMs);
    const end = clock(endMs);
    const startPeriod = start.slice(-2);
    return startPeriod === end.slice(-2) ? `${start.slice(0, -3)} to ${end}` : `${start} to ${end}`;
  };

  const statusText = (event: DayEvent) => {
    if (event.status === "now") {
      return "Now";
    }
    if (event.status === "planned") {
      return `${formatHours(event.hours)} planned`;
    }
    if (event.status === "confirm") {
      return "to confirm";
    }
    if (event.status === "later") {
      return formatHours(event.hours);
    }
    return event.over ? `${formatHours(event.hours)} · over` : `${formatHours(event.hours)} done`;
  };

  return (
    <ol className="mt-1">
      {events.map((event) => {
        const isNow = event.status === "now";
        return (
          <li
            key={event.id}
            className={`-mx-2 grid grid-cols-[8rem_0.625rem_minmax(0,1fr)_auto] items-center gap-2 sm:gap-2.5 rounded-lg px-2 py-1.5 text-sm sm:grid-cols-[9rem_0.625rem_minmax(0,1fr)_auto] ${
              isNow ? "bg-stone-100" : ""
            }`}
          >
            <span className="whitespace-nowrap text-xs tabular-nums text-stone-600 sm:text-sm">{range(event.startMs, event.endMs)}</span>
            <span
              aria-hidden="true"
              className="size-2.5 rounded-sm"
              style={
                event.status === "confirm"
                  ? { border: `1.5px dashed ${event.color}` }
                  : event.plan
                    ? calendarStyle(event.color)
                    : { backgroundColor: event.color }
              }
            />
            <span className={`truncate ${isNow ? "font-medium" : ""}`}>{event.title}</span>
            <span className={`whitespace-nowrap text-xs tabular-nums ${isNow ? "font-semibold text-stone-900" : "text-stone-500"}`}>
              {statusText(event)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
