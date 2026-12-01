"use client";

import { useState, type ReactNode } from "react";
import { saveFold } from "@/lib/folds";

type FoldCardProps = {
  // The cookie key that remembers it folded
  foldKey: string;
  folded: boolean;
  // Left of the header: the color and name
  title: ReactNode;
  // Right of the header: the key numbers, shown open or folded
  numbers: ReactNode;
  // Under the header, only while folded: a thin bar for the week or month
  bar?: ReactNode;
  children: ReactNode;
};

// A phone card on Plan → Week and Month that folds to one line: name, numbers and a thin
// bar. Tap the header to open or fold it; a folded card stays folded next visit.
export default function FoldCard({ foldKey, folded, title, numbers, bar, children }: FoldCardProps) {
  const [open, setOpen] = useState(!folded);

  function toggle() {
    const next = !open;
    setOpen(next);
    saveFold(foldKey, !next);
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white">
      <button type="button" onClick={toggle} aria-expanded={open} className="block w-full px-3.5 py-3 text-left">
        <span className="flex items-center gap-2">
          <span className="flex min-w-0 items-center gap-2 text-base font-semibold">{title}</span>
          <span className="ml-auto shrink-0 text-sm tabular-nums text-stone-500">{numbers}</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className={`size-4 shrink-0 text-stone-400 transition-transform ${open ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          >
            <path d="M4 6l4 4 4-4" />
          </svg>
        </span>
        {!open && bar && <span className="mt-2.5 block">{bar}</span>}
      </button>
      {open && <div className="px-3.5 pb-3.5">{children}</div>}
    </section>
  );
}
