"use client";

import { useState } from "react";

// 1.5 → "1.5", 2 → "2": a number without the "h"
export const plain = (hours: number) => String(Number(hours.toFixed(2)));

// "" is no value (null), a number of hours is that number, anything else is invalid (undefined)
function parseHours(text: string): number | null | undefined {
  const trimmed = text.trim().replace(/h$/i, "");
  if (trimmed === "") {
    return null;
  }
  const hours = Number(trimmed);
  return Number.isFinite(hours) && hours >= 0 ? hours : undefined;
}

// A small hours field that saves when it loses focus (or on Enter). Empty means none, and so
// does 0 unless allowZero is set (a 0h limit is a real limit).
export default function HoursInput({
  value,
  onSave,
  label,
  placeholder = "+",
  allowZero = false,
  unit = false,
  bare = false,
  quiet = false,
  shown,
  hint,
  className = "",
}: {
  value: number | null;
  onSave: (hours: number | null) => void;
  label: string;
  placeholder?: string;
  // Keep 0 as a real value (a 0h limit) instead of treating it as empty
  allowZero?: boolean;
  // Show "3h" rather than "3" (typing "3" or "3h" both work)
  unit?: boolean;
  // No border or height of its own, for sitting inside a box that has them
  bare?: boolean;
  // No border until hovered or focused, with a faint placeholder: an optional number that
  // shouldn't look like something to fill in (a Track only category's hours for a day)
  quiet?: boolean;
  // What the field shows while not being edited, when that differs from what was typed (a day's
  // plan can be larger than its typed hours, from the calendar). Editing starts from value.
  shown?: number | null;
  // The grey hint while editing an empty field (e.g. the calendar's hours)
  hint?: string;
  className?: string;
}) {
  const show = (hours: number | null) =>
    hours !== null && (hours > 0 || allowZero) ? `${plain(hours)}${unit ? "h" : ""}` : "";
  const [text, setText] = useState(show(value));
  const [focused, setFocused] = useState(false);
  // Phones' number keypads have no Enter key, and tapping elsewhere often doesn't leave the
  // field, so a Save button shows while there's an unsaved change (on touch screens only: with
  // a mouse, clicking away saves)
  const changed = focused && text !== show(value);

  function commit() {
    const hours = parseHours(text);
    if (hours === undefined) {
      setText(show(value));
      return;
    }
    const next = hours === 0 && !allowZero ? null : hours;
    setText(show(next));
    if (next !== value) {
      onSave(next);
    }
  }

  const input = (
    <input
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      aria-label={label}
      value={focused || shown === undefined ? text : show(shown)}
      placeholder={focused && hint ? hint : placeholder}
      onChange={(event) => setText(event.target.value)}
      onFocus={() => {
        setText(show(value));
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      className={`text-center text-sm tabular-nums focus:outline-none ${
        bare
          ? "border-0 bg-transparent p-0 placeholder:text-stone-400"
          : quiet
            ? "h-8 rounded-md border border-transparent bg-transparent placeholder:text-stone-300 hover:border-stone-200 focus:border-accent focus:ring-2 focus:ring-accent/30"
            : "h-9 rounded-md border border-stone-200 bg-white placeholder:text-stone-400 focus:border-accent focus:ring-2 focus:ring-accent/30"
      } ${className}`}
    />
  );

  if (bare) {
    return input;
  }
  return (
    <span className="flex items-center gap-1.5">
      {input}
      {changed && (
        <button
          type="button"
          // Keep the field focused until the tap lands, then leave it: leaving saves (once) and
          // closes the keyboard
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
          className="h-9 shrink-0 rounded-md bg-accent px-3 text-sm font-medium text-white pointer-fine:hidden"
        >
          Save
        </button>
      )}
    </span>
  );
}
