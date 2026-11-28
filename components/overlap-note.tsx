"use client";

import { useState } from "react";
import { OVERLAP_EXPLAINED } from "@/lib/clock-time";

// "3h overlapped ⓘ" beside a total. Tapping it (or hovering, on a computer) explains it in a
// small box that floats below, so the text around it doesn't move. Tapping again, or anywhere
// else, closes it.
export default function OverlapNote({ text, className = "" }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        onBlur={() => setOpen(false)}
        aria-expanded={open}
        title={OVERLAP_EXPLAINED}
        className="inline-flex items-center gap-1 rounded outline-none hover:text-stone-600 focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {text}
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 7.25v3.5M8 5.25v.01" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-0 top-full z-30 mt-1.5 block w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-stone-200 bg-white p-2.5 text-xs font-normal leading-relaxed text-stone-600 shadow-md"
        >
          {OVERLAP_EXPLAINED}
        </span>
      )}
    </span>
  );
}
