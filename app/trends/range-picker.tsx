"use client";

import Link from "next/link";
import { useState } from "react";
import type { RangeKey, TrendRange } from "@/lib/trends";
import { RANGE_COOKIE } from "@/lib/trends-range";

// The range choices, like the original time tracker: the last 7 or 14 days or the last month
// as links (?range=1m), and Custom range, which opens two date boxes. Apply sends
// ?range=custom&from=...&to=... as a plain form, so it works without anything clever.
// Under the buttons, the dates the page is showing. Each choice is saved in a cookie, so Trends
// opens on it next time (for a year).
export default function RangePicker({
  ranges,
  current,
  basePath,
  from,
  to,
  dataStart,
  today,
  periodLabel,
  showDates = true,
}: {
  ranges: TrendRange[];
  current: RangeKey;
  basePath: string;
  from: string;
  to: string;
  dataStart: string;
  today: string;
  periodLabel: string;
  // Off when the dates show elsewhere (in the chart card on Trends)
  showDates?: boolean;
}) {
  const [custom, setCustom] = useState(current === "custom");
  const remember = (query: string) => {
    document.cookie = `${RANGE_COOKIE}=${encodeURIComponent(query)}; path=/; max-age=31536000; samesite=lax`;
  };
  // The app's own switch: a gray track, the chosen option raised in white (like Day / Week /
  // Month on the Plan page)
  const button = (active: boolean) =>
    `flex-1 whitespace-nowrap rounded-full px-1 py-1.5 text-center text-xs transition-colors sm:px-2 sm:text-sm ${
      active ? "bg-white font-medium text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"
    }`;

  return (
    <div className="w-full">
      <div className="flex gap-0.5 rounded-full bg-stone-100 p-1" role="group" aria-label="Time range">
        {ranges.map((range) =>
          range.key === "custom" ? (
            <button
              key={range.key}
              type="button"
              aria-pressed={custom}
              onClick={() => setCustom(!custom)}
              className={button(custom || current === "custom")}
            >
              <span className="sm:hidden">{range.short}</span>
              <span className="hidden sm:inline">{range.label}</span>
            </button>
          ) : (
            <Link
              key={range.key}
              href={`${basePath}?range=${range.key}`}
              onClick={() => remember(`range=${range.key}`)}
              aria-current={current === range.key ? "true" : undefined}
              className={button(current === range.key && !custom)}
            >
              {/* "Month" on a phone, "Last month" from sm up */}
              <span className="sm:hidden">{range.short}</span>
              <span className="hidden sm:inline">{range.label}</span>
            </Link>
          )
        )}
      </div>

      {custom && (
        <form
          action={basePath}
          method="get"
          onSubmit={(event) => {
            const data = new FormData(event.currentTarget);
            remember(`range=custom&from=${data.get("from")}&to=${data.get("to")}`);
          }}
          className="mt-3 flex flex-wrap items-end justify-center gap-3 text-sm">
          <input type="hidden" name="range" value="custom" />
          <label className="block">
            <span className="text-xs text-stone-500">From</span>
            <input
              type="date"
              name="from"
              defaultValue={from}
              min={dataStart}
              max={today}
              required
              className="mt-1 block rounded-md border border-stone-200 bg-white px-2 py-1.5"
            />
          </label>
          <label className="block">
            <span className="text-xs text-stone-500">To</span>
            <input
              type="date"
              name="to"
              defaultValue={to}
              min={dataStart}
              max={today}
              required
              className="mt-1 block rounded-md border border-stone-200 bg-white px-2 py-1.5"
            />
          </label>
          <button type="submit" className="rounded-md bg-accent px-4 py-1.5 font-medium text-white">
            Apply
          </button>
        </form>
      )}

      {/* The dates, centered with room above and below */}
      {showDates && <p className="mt-4 mb-1 text-center text-sm tabular-nums text-stone-600">{periodLabel}</p>}
    </div>
  );
}
