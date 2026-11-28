"use client";

import { useState, useTransition } from "react";
import { unignoreEvents } from "./actions";

export type IgnoredEvent = {
  id: string;
  title: string;
  // e.g. "Mon, Nov 16"
  when: string;
};

// The bottom of the Inbox: events you ignored, closed until opened. Undo brings one back:
// it counts again, and shows in the Inbox the next time it loads.
export default function IgnoredList({ events, total }: { events: IgnoredEvent[]; total: number }) {
  const [restored, setRestored] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function undo(id: string) {
    setError(null);
    setRestored((current) => new Set(current).add(id));
    startTransition(async () => {
      const result = await unignoreEvents([id]);
      if (result.error) {
        setError("Couldn't undo. Try again.");
        setRestored((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }
    });
  }

  return (
    <details className="group mt-10 rounded-xl border border-stone-200 bg-white px-4 py-3 sm:px-5">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm text-stone-600 [&::-webkit-details-marker]:hidden">
        <span>
          Ignored <span className="text-stone-400">{total} {total === 1 ? "event" : "events"}</span>
        </span>
        <span aria-hidden="true" className="text-xs text-stone-400 transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <p className="mt-2 text-xs text-stone-400">These don&apos;t count anywhere. Undo brings one back.</p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <ul className="mt-2 divide-y divide-stone-100">
        {events.map((event) => (
          <li key={event.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 truncate">
              {event.title} <span className="text-stone-400">· {event.when}</span>
            </span>
            {restored.has(event.id) ? (
              <span className="shrink-0 text-xs text-stone-500">Back in the Inbox</span>
            ) : (
              <button
                type="button"
                onClick={() => undo(event.id)}
                className="shrink-0 text-sm font-medium text-accent hover:underline"
              >
                Undo
              </button>
            )}
          </li>
        ))}
      </ul>
      {total > events.length && (
        <p className="mt-2 text-xs text-stone-400">Showing the latest {events.length}.</p>
      )}
    </details>
  );
}
