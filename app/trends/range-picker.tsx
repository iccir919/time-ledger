"use client";

import Link from "next/link";
import { useState } from "react";
import type { RangeKey, TrendRange } from "@/lib/trends";

// The range choices, like the original time tracker: Last 7, 30 and 60 days as links
// (?range=30d), and Custom range, which opens two date boxes. Apply sends
// ?range=custom&from=...&to=... as a plain form, so it works without anything clever.
// Under the buttons, the dates the page is showing.
export default function RangePicker({
  ranges,
  current,
  basePath,
  from,
  to,
  dataStart,
  today,
  periodLabel,
}: {
  ranges: TrendRange[];
  current: RangeKey;
  basePath: string;
  from: string;
  to: string;
  dataStart: string;
  today: string;
  periodLabel: string;
}) {
  const [custom, setCustom] = useState(current === "custom");
  const button = (active: boolean) =>
    `flex-1 rounded-lg px-2 py-2 text-center text-sm font-medium transition-colors ${
      active ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
    }`;

  return (
    <div className="w-full">
      <div className="flex gap-2" role="group" aria-label="Time range">
        {ranges.map((range) =>
          range.key === "custom" ? (
            <button
              key={range.key}
              type="button"
              aria-pressed={custom}
              onClick={() => setCustom(!custom)}
              className={button(custom || current === "custom")}
            >
              <span className="sm:hidden">Custom</span>
              <span className="hidden sm:inline">{range.label}</span>
            </button>
          ) : (
            <Link
              key={range.key}
              href={`${basePath}?range=${range.key}`}
              aria-current={current === range.key ? "true" : undefined}
              className={button(current === range.key && !custom)}
            >
              {/* "30 days" on a phone, "Last 30 days" from sm up */}
              <span className="sm:hidden">{range.label.replace("Last ", "")}</span>
              <span className="hidden sm:inline">{range.label}</span>
            </Link>
          )
        )}
      </div>

      {custom && (
        <form action={basePath} method="get" className="mt-3 flex flex-wrap items-end justify-center gap-3 text-sm">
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

      <p className="mt-2 text-center text-sm text-stone-500">{periodLabel}</p>
    </div>
  );
}
