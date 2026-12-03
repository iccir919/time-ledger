import type { ReactNode } from "react";
import { missedStyle, stripeOf } from "@/components/goal-meter";
import { formatHours } from "@/lib/hours";

// The labelled lines under a bar, each with a swatch that matches its part of the bar. Only the
// app's words: Done, Plan, Goal, Limit and Over, plus "Done + plan" (where the week lands if the
// plan happens). Used by Week and Month so they read the same way.

export type HourLine = {
  key: string;
  label: string;
  hours: number;
  swatch: "solid" | "planned" | "faint" | "stripe" | "tick" | "empty" | "none";
  strong?: boolean;
};

// The lines for one bar. A limit shows Done, Limit and any Over; anything else shows Done, Plan
// (still ahead, while there is some), Done + plan (while there's plan) and the Goal.
export function linesFor({
  done,
  planned = 0,
  target = null,
  isLimit = false,
  showPlannedWhenZero = false,
}: {
  done: number;
  planned?: number;
  // Accepted for callers that pass it; time that didn't happen shows in the bar only
  missed?: number;
  target?: number | null;
  isLimit?: boolean;
  // Week shows "Plan 0h" while the week is still open, so the line doesn't come and go
  showPlannedWhenZero?: boolean;
}): HourLine[] {
  const past = target === null ? 0 : done - target;
  if (target !== null && isLimit) {
    return [
      { key: "done", label: "Done", hours: done, swatch: "solid", strong: true },
      { key: "limit", label: "Limit", hours: target, swatch: "tick" },
      ...(past > 0.005 ? [{ key: "over", label: "Over", hours: past, swatch: "stripe" as const }] : []),
    ];
  }
  const lines: HourLine[] = [{ key: "done", label: "Done", hours: done, swatch: "solid", strong: true }];
  if (planned > 0.005 || showPlannedWhenZero) {
    lines.push({ key: "planned", label: "Plan", hours: planned, swatch: "planned" });
  }
  if (planned > 0.005) {
    lines.push({ key: "total", label: "Done + plan", hours: done + planned, swatch: "none", strong: true });
  }
  if (target !== null) {
    lines.push({ key: "goal", label: "Goal", hours: target, swatch: "tick" });
  }
  return lines;
}

export default function HourLines({
  lines,
  color,
  columns = 1,
  className = "",
}: {
  lines: HourLine[];
  // Two side by side on phones, to save height
  columns?: 1 | 2;
  // The category's color, for the done, missed and over swatches
  color: string;
  className?: string;
}) {
  const swatch = (kind: HourLine["swatch"]): ReactNode => {
    if (kind === "tick") {
      return <span className="mx-auto block h-3 w-0.5 rounded-full bg-stone-900" />;
    }
    if (kind === "none") {
      return <span />;
    }
    if (kind === "faint") {
      return <span className="block h-2 w-3 rounded-sm" style={missedStyle(color)} />;
    }
    const background =
      kind === "solid"
        ? color
        : kind === "stripe"
            ? stripeOf(color)
            : kind === "planned"
              ? "#d6d3d1"
              : "#f5f5f4";
    return <span className="block h-2 w-3 rounded-sm" style={{ background }} />;
  };

  return (
    <dl
      className={`grid items-center gap-x-2 gap-y-1 text-xs tabular-nums ${
        columns === 2 ? "grid-cols-[0.75rem_1fr_auto_0.75rem_1fr_auto]" : "grid-cols-[0.75rem_1fr_auto]"
      } ${className}`}
    >
      {lines.map((line) => (
        <div key={line.key} className="contents">
          <dt className="contents">
            {swatch(line.swatch)}
            <span className="text-stone-500">{line.label}</span>
          </dt>
          <dd className={`text-right ${line.strong ? "font-semibold text-stone-900" : "text-stone-700"}`}>
            {formatHours(line.hours)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
