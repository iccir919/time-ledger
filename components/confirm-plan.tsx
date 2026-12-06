"use client";

import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/button";
import type { ToConfirm } from "@/lib/plan-confirm";
import { confirmPlanBlock, keepLoggedPlan, skipPlanBlock, undoPlanConfirmation } from "@/app/inbox/confirm-actions";
import { formatHours } from "@/lib/hours";

// What happened to a passed Plan block, once chosen
// kept: Already logged, what was logged is all that happened
export type Settled = "done" | "skipped" | "kept";

// How long the "Added to your Log calendar" line stays before the row or popup goes away
export const SETTLED_MS = 4000;

// "14:15" → minutes after midnight
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// The choices for one passed Plan block: Change time on the left, Didn't happen and Done on the
// right. Done copies it to the Log calendar; Change time copies it at the times you type instead.
// When part of it is already logged in its category, the right side is Already logged and
// "Add the rest (0.75h)", which copies only the part not logged.
// Once chosen, the same spot says so, with Undo. Used by the Inbox and the Today timeline.
export function ConfirmControls({
  block,
  onSettled,
  onUndone,
}: {
  block: ToConfirm;
  onSettled?: (status: Settled) => void;
  onUndone?: () => void;
}) {
  const [mode, setMode] = useState<"idle" | "editing" | "saving" | Settled>("idle");
  const [start, setStart] = useState(block.start);
  const [end, setEnd] = useState(block.end);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<{ error?: string }>, next: "idle" | Settled) {
    const before = mode;
    setError(null);
    setMode("saving");
    const result = await action();
    if (result.error) {
      setError(result.error);
      setMode(before === "saving" ? "idle" : before);
      return;
    }
    setMode(next);
    if (next === "idle") {
      onUndone?.();
    } else {
      onSettled?.(next);
    }
  }

  // The typed times as hours (an end before the start runs past midnight)
  const typedHours = (((minutesOf(end) - minutesOf(start) + 24 * 60) % (24 * 60)) || 0) / 60;
  const busy = mode === "saving";

  const partlyLogged = block.logged.length > 0;
  const settledText = {
    done: "Added to your Log calendar",
    skipped: "Marked as didn't happen",
    kept: "Kept what you logged",
  };

  if (mode === "done" || mode === "skipped" || mode === "kept") {
    return (
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className={mode === "skipped" ? "text-stone-500" : "text-accent"}>{settledText[mode]}</span>
        <button
          type="button"
          onClick={() => run(() => undoPlanConfirmation(block.id), "idle")}
          className="text-sm text-stone-500 hover:text-stone-800 hover:underline"
        >
          Undo
        </button>
      </div>
    );
  }

  return (
    <div>
      {mode === "editing" ? (
        <div className="rounded-lg bg-stone-50 px-3 py-2.5">
          <p className="text-sm text-stone-600">What actually happened</p>
          <div className="mt-2 flex items-center gap-2 text-sm text-stone-600">
            <input
              type="time"
              step={900}
              value={start}
              onChange={(event) => setStart(event.target.value)}
              aria-label="Start time"
              className="h-9 min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-2 tabular-nums sm:max-w-32 sm:flex-none"
            />
            <span>to</span>
            <input
              type="time"
              step={900}
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              aria-label="End time"
              className="h-9 min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-2 tabular-nums sm:max-w-32 sm:flex-none"
            />
          </div>
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <button type="button" onClick={() => setMode("idle")} className={buttonClasses("secondary", "sm")}>
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || start === end}
              onClick={() =>
                run(() => confirmPlanBlock(block.id, { date: block.date, start, end, timeZone: "" }), "done")
              }
              className={buttonClasses("primary", "sm")}
            >
              Save {Number(typedHours.toFixed(2))}h
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("editing")}
            className="text-sm text-stone-500 hover:text-stone-800 hover:underline"
          >
            Change time
          </button>
          {partlyLogged ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => keepLoggedPlan(block.id), "kept")}
                className={`ml-auto ${buttonClasses("secondary", "sm")}`}
              >
                Already logged
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => confirmPlanBlock(block.id), "done")}
                className={buttonClasses("primary", "sm")}
              >
                Add the rest ({formatHours(block.openHours)})
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => skipPlanBlock(block.id), "skipped")}
                className={`ml-auto ${buttonClasses("secondary", "sm")}`}
              >
                Didn&apos;t happen
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => confirmPlanBlock(block.id), "done")}
                className={buttonClasses("primary", "sm")}
              >
                Done
              </button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

// The Inbox's "Did these happen?" list. A row that's just been settled stays a few seconds
// with its message and Undo (the server has already dropped it), then goes.
export function ConfirmList({ blocks }: { blocks: ToConfirm[] }) {
  const [settled, setSettled] = useState<Record<string, ToConfirm>>({});

  // Clear rows a few seconds after they're settled
  useEffect(() => {
    const ids = Object.keys(settled);
    if (ids.length === 0) {
      return;
    }
    const timer = setTimeout(() => setSettled({}), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [settled]);

  const rows = [...blocks, ...Object.values(settled).filter((block) => !blocks.some((row) => row.id === block.id))].sort(
    (a, b) => a.startMs - b.startMs
  );

  return (
    <ul className="divide-y divide-stone-100">
      {rows.map((block) => (
        <li key={block.id} className="py-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: block.color }} />
            <span className="truncate font-medium">{block.title}</span>
            <span className="ml-auto shrink-0 tabular-nums text-stone-500">Planned {block.label}</span>
          </div>
          {block.logged.length > 0 && <LoggedParts block={block} />}
          <div className="mt-2 pl-[1.125rem]">
            <ConfirmControls
              block={block}
              onSettled={() => setSettled((current) => ({ ...current, [block.id]: block }))}
              onUndone={() =>
                setSettled((current) => {
                  const next = { ...current };
                  delete next[block.id];
                  return next;
                })
              }
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

// For a plan partly covered by logged time: a bar across the planned time (logged solid, the
// rest dashed), then what's logged and what isn't
function LoggedParts({ block }: { block: ToConfirm }) {
  const length = block.endMs - block.startMs;
  const place = (span: { startMs: number; endMs: number }) => ({
    left: `${((span.startMs - block.startMs) / length) * 100}%`,
    width: `${((span.endMs - span.startMs) / length) * 100}%`,
  });
  const loggedHours = block.logged.reduce((sum, span) => sum + (span.endMs - span.startMs) / 3_600_000, 0);

  return (
    <div className="mt-2 pl-[1.125rem]">
      <div className="relative h-2 rounded-[3px] bg-stone-100" aria-hidden="true">
        {block.logged.map((span) => (
          <span
            key={`l${span.startMs}`}
            className="absolute inset-y-0 rounded-[2px]"
            style={{ ...place(span), backgroundColor: block.color }}
          />
        ))}
        {block.open.map((span) => (
          <span
            key={`o${span.startMs}`}
            className="absolute inset-y-0 box-border rounded-[2px]"
            style={{ ...place(span), border: `1.5px dashed ${block.color}` }}
          />
        ))}
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm tabular-nums">
        <dt className="text-stone-500">Already logged</dt>
        <dd>
          {block.loggedLabel} · {formatHours(loggedHours)}
        </dd>
        <dt className="text-stone-500">Not logged</dt>
        <dd>
          {block.openLabel} · {formatHours(block.openHours)}
        </dd>
      </dl>
    </div>
  );
}
