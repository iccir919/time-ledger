import { stripeOf } from "@/components/goal-meter";

// The Today card's timeline: the day as a strip, with each event spanning its time in its
// category's color, top to bottom. Done time is solid; time still ahead (the rest of an event
// going on now, or a block later on the Plan calendar) is tinted with an outline, the same
// shape as done time. Blocks have soft rounded ends, square where two meet. A red line marks now.
// Wide screens get one strip; phones get three shorter ones (morning, afternoon, evening),
// so short events stay visible.

export type StripBlock = {
  id: string;
  title: string;
  color: string;
  startMs: number;
  endMs: number;
  // true for time still ahead (outlined), false for done time (solid)
  ahead: boolean;
  // Done time past the category's weekly limit (striped)
  over?: boolean;
};

type DayStripProps = {
  blocks: StripBlock[];
  // Midnight at the start of today, in the user's time zone
  dayStartMs: number;
  nowMs: number;
};

const HOUR = 3600 * 1000;
// The usual range; it widens to fit anything earlier or later, up to the whole day (for sleep)
const DEFAULT_START = 8;
const DEFAULT_END = 22;

// 8 → "8a", 12 → "12p", 0 or 24 → "12a"
function hourLabel(hour: number) {
  const h = hour % 24;
  const suffix = h < 12 ? "a" : "p";
  return `${h % 12 === 0 ? 12 : h % 12}${suffix}`;
}

// "9:15 AM" from hours after midnight, for the hover text
function timeLabel(hours: number) {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

// One strip covering [from, to) hours of the day, with labels underneath
function Strip({
  blocks,
  from,
  to,
  nowHour,
  labels,
}: {
  blocks: { id: string; title: string; color: string; start: number; end: number; ahead: boolean; over?: boolean }[];
  from: number;
  to: number;
  nowHour: number;
  labels: number[];
}) {
  const span = to - from;
  const left = (hour: number) => `${((hour - from) / span) * 100}%`;
  const width = (start: number, end: number) => `${((end - start) / span) * 100}%`;
  const visible = blocks
    .map((block) => ({ ...block, start: Math.max(block.start, from), end: Math.min(block.end, to) }))
    .filter((block) => block.end > block.start);
  // Ahead blocks first, so done time draws on top where they overlap
  visible.sort((a, b) => Number(b.ahead) - Number(a.ahead));
  // Soft rounded ends, except where a block meets another (like an event going on now, split
  // into its done and ahead parts), so joined blocks read as one
  const MINUTE = 1 / 60;
  const RADIUS = "4px";
  const corners = (block: (typeof visible)[number]) => {
    const joinsLeft = visible.some((other) => other !== block && Math.abs(other.end - block.start) < MINUTE);
    const joinsRight = visible.some((other) => other !== block && Math.abs(other.start - block.end) < MINUTE);
    const left = joinsLeft ? "0" : RADIUS;
    const right = joinsRight ? "0" : RADIUS;
    return { borderRadius: `${left} ${right} ${right} ${left}` };
  };

  return (
    <div className="min-w-0 flex-1">
      <div className="relative h-7 overflow-hidden rounded-lg bg-stone-100">
        {visible.map((block) => (
          <div
            key={`${block.id}-${block.ahead ? "ahead" : "done"}`}
            title={`${block.title} · ${timeLabel(block.start)} to ${timeLabel(block.end)}${
              block.ahead ? " (ahead)" : block.over ? " (over the limit)" : ""
            }`}
            className="absolute inset-y-0"
            style={{
              left: left(block.start),
              width: width(block.start, block.end),
              ...corners(block),
              ...(block.ahead
                ? { backgroundColor: `${block.color}33`, boxShadow: `inset 0 0 0 1.5px ${block.color}` }
                : block.over
                  ? { background: stripeOf(block.color) }
                  : { backgroundColor: block.color }),
            }}
          />
        ))}
        {nowHour > from && nowHour < to && (
          <div className="absolute -inset-y-0.5 w-0.5 bg-red-600" style={{ left: left(nowHour) }} />
        )}
      </div>
      <div className="relative mt-1 h-4 text-[11px] tabular-nums text-stone-500">
        {labels.map((hour) => (
          <span
            key={hour}
            className="absolute"
            style={
              hour === from
                ? { left: 0 }
                : hour === to
                  ? { right: 0 }
                  : { left: left(hour), transform: "translateX(-50%)" }
            }
          >
            {hourLabel(hour)}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function DayStrip({ blocks, dayStartMs, nowMs }: DayStripProps) {
  // Hours after midnight, kept inside today
  const hoursOf = (ms: number) => Math.min(24, Math.max(0, (ms - dayStartMs) / HOUR));
  const items = blocks
    .map((block) => ({ ...block, start: hoursOf(block.startMs), end: hoursOf(block.endMs) }))
    .filter((block) => block.end > block.start);

  // The range: 8a to 10p, widened to whole hours to fit every event
  const from = Math.min(DEFAULT_START, ...items.map((block) => Math.floor(block.start)));
  const to = Math.max(DEFAULT_END, ...items.map((block) => Math.ceil(block.end)));
  const nowHour = hoursOf(nowMs);

  // Wide screens: labels every 4 hours (on the clock, e.g. 12p, 4p), plus both ends
  const wideLabels = [from];
  for (let hour = Math.ceil((from + 1) / 4) * 4; hour <= to - 2; hour += 4) {
    wideLabels.push(hour);
  }
  wideLabels.push(to);

  // Phones: morning until noon, afternoon until 5p, evening after
  const periods = [
    { name: "Morning", from, to: Math.max(from, 12) },
    { name: "Afternoon", from: Math.max(from, 12), to: Math.min(to, 17) },
    { name: "Evening", from: Math.min(to, 17), to },
  ].filter((period) => period.to > period.from);

  return (
    <div>
      <div className="hidden sm:block">
        <Strip blocks={items} from={from} to={to} nowHour={nowHour} labels={wideLabels} />
      </div>

      <div className="space-y-2 sm:hidden">
        {periods.map((period) => (
          <div key={period.name} className="flex items-start gap-3">
            <span className="w-[4.5rem] shrink-0 pt-1.5 text-xs font-medium text-stone-600">{period.name}</span>
            <Strip
              blocks={items}
              from={period.from}
              to={period.to}
              nowHour={nowHour}
              labels={[period.from, period.to]}
            />
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-sm bg-stone-500" />
          Done
        </span>
        {items.some((block) => block.over) && (
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3.5 rounded-sm" style={{ background: stripeOf("#78716c") }} />
            Over a limit
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-sm bg-stone-500/20 shadow-[inset_0_0_0_1.5px_#78716c]" />
          Ahead
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-red-600" />
          Now
        </span>
      </div>
    </div>
  );
}
