import type { CSSProperties } from "react";

// The app's one bar for time against a target, used by Week, Day, Month and the dashboard so
// they all read the same way:
// - solid: done, up to the target
// - past the target: solid for a goal (extra is good), striped for a limit (over is not)
// - hollow (an outline in the category color): planned time that didn't happen
// - dashed: a Plan block whose time passed, waiting for Done or Didn't happen
// - tinted with an outline: plan still ahead that has a time on the Plan calendar
// - gray: plan still ahead with no time yet
// - a black tick at the target
// Colors come from the category, so the bar always matches its swatch.

type GoalMeterProps = {
  color: string;
  done: number;
  // Hours still planned (gray)
  ahead?: number;
  // How much of ahead is on the Plan calendar (drawn tinted and outlined, before the gray)
  scheduled?: number;
  // The goal, limit or day's plan; null for none (then the bar is just done and planned)
  target?: number | null;
  isLimit?: boolean;
  // Planned hours that didn't happen (faint)
  missed?: number;
  // Hours of passed Plan blocks still to confirm (dashed), apart from ahead and missed
  toConfirm?: number;
  // Leave room after the target so its tick isn't at the very end (for wide bars)
  headroom?: boolean;
  // Hours a full bar stands for, shared by the bars in one row so their lengths compare
  // (otherwise each bar is scaled to itself)
  scaleTo?: number;
  // When the tick shows: always, or only once done passes the target
  tick?: "always" | "over";
  height?: number;
  label?: string;
  className?: string;
};

// Missed time: an outline in the category color, so it can't be mistaken for gray planned time
export const missedStyle = (color: string): CSSProperties => ({
  background: "transparent",
  boxShadow: `inset 0 0 0 1.5px ${color}`,
});
// Plan ahead with a time on the Plan calendar: a light tint with an outline, like calendar
// blocks on the Today timeline
export const calendarStyle = (color: string): CSSProperties => ({
  backgroundColor: `color-mix(in srgb, ${color} 20%, transparent)`,
  boxShadow: `inset 0 0 0 1.5px ${color}`,
});
// Time past a limit: stripes of the category color
export const stripeOf = (color: string) =>
  `repeating-linear-gradient(135deg, ${color} 0 3px, color-mix(in srgb, ${color} 35%, transparent) 3px 6px)`;

export default function GoalMeter({
  color,
  done,
  ahead = 0,
  scheduled = 0,
  target = null,
  isLimit = false,
  missed = 0,
  toConfirm = 0,
  headroom = false,
  scaleTo,
  tick = "always",
  height = 8,
  label,
  className = "",
}: GoalMeterProps) {
  const onCalendar = Math.min(Math.max(0, scheduled), ahead);
  const within = target === null ? done : Math.min(done, target);
  const past = target === null ? 0 : Math.max(0, done - target);
  const reach = Math.max(target ?? 0, within + past + missed + toConfirm + ahead);
  const full = Math.max(reach, scaleTo ?? 0);
  const scale = full === 0 ? 1 : headroom ? full / 0.9 : full;
  const share = (hours: number) => `${(hours / scale) * 100}%`;
  // A 0h limit still gets its tick, at the very start
  const hasTarget = target !== null && (target > 0 || isLimit);
  const showTick = hasTarget && (tick === "always" || done > target!);

  return (
    // With a label, it's also the hover text, so the exact numbers are a hover away
    <div className={`relative ${className}`} role={label ? "img" : undefined} aria-label={label} title={label}>
      <div className="flex overflow-hidden rounded-full bg-stone-100" style={{ height }}>
        <div style={{ width: share(within), backgroundColor: color }} />
        <div style={{ width: share(past), background: isLimit ? stripeOf(color) : color }} />
        <div style={{ width: share(missed), ...missedStyle(color) }} />
        {/* Only drawn when there is some: a border has width even at 0% */}
        {toConfirm > 0 && (
          <div style={{ width: share(toConfirm), border: `1.5px dashed ${color}`, boxSizing: "border-box" }} />
        )}
        <div style={{ width: share(onCalendar), ...calendarStyle(color) }} />
        <div className="bg-stone-300" style={{ width: share(ahead - onCalendar) }} />
      </div>
      {showTick && (
        <div
          aria-hidden="true"
          className="absolute w-0.5 rounded-full bg-stone-900"
          // A thin white edge, so it reads as a marker even where it crosses the fill
          style={{
            left: `calc(${share(target!)} - 1px)`,
            top: -4,
            height: height + 8,
            boxShadow: "0 0 0 1.5px #fff",
          }}
        />
      )}
    </div>
  );
}

// The words under a bar: done against the target first ("13.5 / 19h"), then a quieter note:
// "4h over" for a limit (done time only) and "+4 planned" for plan still ahead. Done and
// planned are never added together, so "13.5 / 19h" always means done. Done past a goal shows
// in the bar, not as words.
export function meterLabel(done: number, ahead: number, target: number | null, isLimit: boolean) {
  const plain = (hours: number) => String(Number(hours.toFixed(2)));
  const past = target === null ? 0 : done - target;
  const pastText = isLimit && past > 0.005 ? `${plain(past)}h over` : "";
  const plannedText = ahead > 0.005 ? `+${plain(ahead)} planned` : "";
  return {
    total: target === null ? `${plain(done)}h` : `${plain(done)} / ${plain(target)}h${isLimit ? " max" : ""}`,
    note: [pastText, plannedText].filter(Boolean).join(" · "),
  };
}
