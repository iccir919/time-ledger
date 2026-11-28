"use client";

import { useState, useTransition } from "react";
import { approveCategories, ignoreEvents, undoCategories, unignoreEvents } from "./actions";

export type InboxCategoryGroup = {
  id: string;
  name: string;
  categories: { id: string; name: string; color: string }[];
};

export type InboxRow = {
  // The title for a group of events; an event ID for one event inside it
  key: string;
  title: string;
  // e.g. "3 events · 3h · Time Tracker"
  meta: string;
  eventIds: string[];
  // The category last picked for this title, if any
  suggestedCategoryId: string | null;
  // One event of a group, listed under "Show each event"
  items?: InboxRow[];
};

// A row that was approved (with its category) or ignored
type Done = { categoryId: string; eventIds: string[] } | { ignored: true; eventIds: string[] };

// One week of the Inbox. Every row has the same picker and Approve button; a suggestion just
// starts picked. Nothing changes until Approve. Each row can be ignored instead.
// Approved and ignored rows stay, with an Undo.
export default function InboxWeek({
  label,
  count,
  rows,
  groups,
}: {
  label: string;
  count: number;
  rows: InboxRow[];
  groups: InboxCategoryGroup[];
}) {
  const allRows = rows.flatMap((row) => [row, ...(row.items ?? [])]);
  const [choice, setChoice] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      allRows.filter((row) => row.suggestedCategoryId).map((row) => [row.key, row.suggestedCategoryId!])
    )
  );
  const [done, setDone] = useState<Record<string, Done>>({});
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const categoryById = new Map(groups.flatMap((group) => group.categories).map((c) => [c.id, c]));
  // Events already approved (in a group or one by one), so they aren't sent twice
  const doneIds = new Set(Object.values(done).flatMap((entry) => entry.eventIds));
  const openIds = (row: InboxRow) => row.eventIds.filter((id) => !doneIds.has(id));

  function approve(targets: InboxRow[]) {
    const assignments = targets
      .map((row) => ({ key: row.key, eventIds: openIds(row), categoryId: choice[row.key] }))
      .filter((entry) => entry.categoryId && entry.eventIds.length > 0);
    if (assignments.length === 0) {
      return;
    }
    setError(null);
    setDone((current) => {
      const next = { ...current };
      for (const entry of assignments) {
        next[entry.key] = { categoryId: entry.categoryId, eventIds: entry.eventIds };
      }
      return next;
    });
    startTransition(async () => {
      const result = await approveCategories(
        assignments.map(({ eventIds, categoryId }) => ({ eventIds, categoryId }))
      );
      if (result.error) {
        setError("Couldn't save. Try again.");
        setDone((current) => {
          const next = { ...current };
          for (const entry of assignments) {
            delete next[entry.key];
          }
          return next;
        });
      }
    });
  }

  // Ignore a row's events: they leave the Inbox and stop counting
  function ignore(row: InboxRow) {
    const eventIds = openIds(row);
    if (eventIds.length === 0) {
      return;
    }
    setError(null);
    setDone((current) => ({ ...current, [row.key]: { ignored: true, eventIds } }));
    startTransition(async () => {
      const result = await ignoreEvents(eventIds);
      if (result.error) {
        setError("Couldn't ignore. Try again.");
        setDone((current) => {
          const next = { ...current };
          delete next[row.key];
          return next;
        });
      }
    });
  }

  function undo(key: string) {
    const entry = done[key];
    if (!entry) {
      return;
    }
    setError(null);
    setDone((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    startTransition(async () => {
      const result = "ignored" in entry ? await unignoreEvents(entry.eventIds) : await undoCategories(entry.eventIds);
      if (result.error) {
        setError("Couldn't undo. Try again.");
        setDone((current) => ({ ...current, [key]: entry }));
      }
    });
  }

  // Rows "Approve all" would approve: groups (and single events) with a category picked
  const ready = rows.filter((row) => !done[row.key] && choice[row.key] && openIds(row).length > 0);

  function rowControls(row: InboxRow, small = false) {
    const entry = done[row.key];
    if (entry) {
      const category = "ignored" in entry ? undefined : categoryById.get(entry.categoryId);
      return (
        <>
          {"ignored" in entry ? (
            <span className="truncate text-sm text-stone-500">Ignored, won&apos;t count</span>
          ) : (
            <span className="flex items-center gap-1.5 truncate text-sm text-accent">
              ✓ {category?.name ?? "Done"}
            </span>
          )}
          <button
            type="button"
            onClick={() => undo(row.key)}
            className="rounded-md border border-stone-200 py-1 text-xs text-stone-600 transition-colors hover:bg-stone-50"
          >
            Undo
          </button>
          <span className="hidden sm:block" />
        </>
      );
    }

    const picked = choice[row.key] ? categoryById.get(choice[row.key]) : undefined;
    return (
      <>
        {/* A native select under a styled face: the face shows the dot and name */}
        <label
          className={`relative flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-stone-300 bg-white px-2 ${
            small ? "py-0.5 text-xs" : "py-1 text-sm"
          }`}
        >
          {picked ? (
            <>
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: picked.color }} />
              <span className="truncate">{picked.name}</span>
            </>
          ) : (
            <>
              <span className="size-2 shrink-0 rounded-full border border-dashed border-stone-400" />
              <span className="truncate text-stone-400">Choose…</span>
            </>
          )}
          <span className="ml-auto pl-1 text-[10px] text-stone-400">▾</span>
          <select
            value={choice[row.key] ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setChoice((current) => {
                const next = { ...current };
                if (value) {
                  next[row.key] = value;
                } else {
                  delete next[row.key];
                }
                return next;
              });
            }}
            aria-label={`Category for ${row.title}`}
            className="absolute inset-0 cursor-pointer opacity-0"
          >
            <option value="">Choose…</option>
            {groups.map((group) => (
              <optgroup key={group.id} label={group.name}>
                {group.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => approve([row])}
          disabled={!picked}
          className={`rounded-md bg-accent font-medium text-white transition-colors hover:bg-accent-hover disabled:bg-stone-100 disabled:text-stone-400 ${
            small ? "py-0.5 text-xs" : "py-1 text-sm"
          }`}
        >
          Approve
        </button>
        {/* Wider screens: an icon beside Approve. Phones: "Ignore" under the title instead. */}
        <button
          type="button"
          onClick={() => ignore(row)}
          title="Ignore: won't count anywhere"
          aria-label={`Ignore ${row.title}`}
          className={`hidden items-center justify-center rounded-md border border-stone-200 text-stone-500 transition-colors hover:bg-stone-50 hover:text-stone-800 sm:flex ${
            small ? "py-0.5" : "py-1"
          }`}
        >
          <EyeOffIcon />
        </button>
      </>
    );
  }

  // Phones: a small "Ignore" on its own line under a row's details (wider screens use the icon).
  // Its own line, so a long title or date never cuts it off.
  function phoneIgnore(row: InboxRow) {
    if (done[row.key]) {
      return null;
    }
    return (
      <button
        type="button"
        onClick={() => ignore(row)}
        className="mt-1 flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800 sm:hidden"
      >
        <EyeOffIcon small />
        Ignore
      </button>
    );
  }

  return (
    <section className="mt-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="flex items-baseline gap-2 text-sm font-semibold text-stone-700">
          {label}
          <span className="font-normal text-stone-400">
            {count} {count === 1 ? "event" : "events"}
          </span>
        </h2>
        {ready.length > 1 && (
          <button
            type="button"
            onClick={() => approve(ready)}
            className="rounded-md border border-stone-200 bg-white px-3 py-1 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
          >
            Approve all {ready.length}
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      <ul className="mt-2 divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
        {rows.map((row) => (
          <li key={row.key} className="px-4 py-3 sm:px-5">
            <div className="grid grid-cols-[minmax(0,1fr)_8.5rem_5rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_5.5rem_2.25rem] sm:gap-3">
              <div className="min-w-0">
                <p
                  className={`truncate font-medium ${done[row.key] && "ignored" in done[row.key] ? "text-stone-400 line-through" : ""}`}
                >
                  {row.title}
                </p>
                <p className="mt-0.5 truncate text-sm text-stone-500">{row.meta}</p>
                {phoneIgnore(row)}
              </div>
              {rowControls(row)}
            </div>

            {/* A group's events, each with its own picker, to sort one differently */}
            {row.items && !done[row.key] && (
              <details className="mt-2">
                <summary className="cursor-pointer rounded text-sm text-stone-500 outline-none hover:text-stone-800 focus-visible:ring-2 focus-visible:ring-accent/40">
                  Show each event
                </summary>
                <ul className="mt-2 space-y-2 border-l border-stone-200 pl-4">
                  {row.items.map((item) => (
                    <li
                      key={item.key}
                      className="grid grid-cols-[minmax(0,1fr)_8.5rem_5rem] items-center gap-2 text-sm sm:grid-cols-[minmax(0,1fr)_10rem_5.5rem_2.25rem] sm:gap-3"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-stone-600">{item.meta}</span>
                        {phoneIgnore(item)}
                      </span>
                      {rowControls(item, true)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EyeOffIcon({ small = false }: { small?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={small ? "size-3.5" : "size-4"} fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M3 3l14 14" strokeLinecap="round" />
      <path d="M8.2 5.3A8 8 0 0 1 10 5c4 0 6.7 3.5 7.5 5-.4.8-1.3 2-2.5 3M12.5 14.4A7.6 7.6 0 0 1 10 15c-4 0-6.7-3.5-7.5-5 .5-1 1.6-2.4 3.1-3.5" strokeLinecap="round" />
      <path d="M8.3 8.4a2.4 2.4 0 0 0 3.3 3.3" strokeLinecap="round" />
    </svg>
  );
}