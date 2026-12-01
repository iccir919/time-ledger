import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClasses } from "@/components/button";
import Switch, { type SwitchOption } from "@/components/switch";

export type PlanView = "day" | "week" | "month";

// One arrow: where it goes, or null when you can't go further that way
type Arrow = { href: string | null; label: string };

type PlanTopBarProps = {
  view: PlanView;
  // Where each Day | Week | Month option goes, keeping the date you're looking at
  viewHrefs: Record<PlanView, string>;
  // The day, week or month shown, e.g. "Wed, Dec 2", "Nov 30 to Dec 6", "November 2026"
  title: string;
  todayHref: string;
  previous: Arrow;
  next: Arrow;
  // Shown at the right of the date row (Week's Plan | Calendar switch)
  extra?: ReactNode;
};

const squareButton =
  "flex size-8 items-center justify-center rounded-full text-lg leading-none text-stone-500 transition-colors hover:bg-stone-200/70 hover:text-stone-900";
const disabledSquareButton = "flex size-8 items-center justify-center text-lg leading-none text-stone-300";

// Builds a Plan page link. The view is always spelled out, since a bare /budget opens Day.
// date is a day ("2026-12-02") for Day, any day in the week for Week, "2026-12" for Month.
// Leave it out for today.
export function planHref(view: PlanView, date?: string) {
  const search = new URLSearchParams({ view });
  if (date) {
    search.set(view === "day" ? "date" : view, date);
  }
  return `/budget?${search.toString()}`;
}

// The bar above every Plan view: the title with Day | Week | Month, then Today, ‹ › and
// the day, week or month shown.
export default function PlanTopBar({ view, viewHrefs, title, todayHref, previous, next, extra }: PlanTopBarProps) {
  const viewOptions: SwitchOption<PlanView>[] = [
    { key: "day", label: "Day", href: viewHrefs.day },
    { key: "week", label: "Week", href: viewHrefs.week },
    { key: "month", label: "Month", href: viewHrefs.month },
  ];

  const navLabel = view === "day" ? "Choose a day" : view === "week" ? "Choose a week" : "Choose a month";

  return (
    <>
      {/* The title and Day | Week | Month */}
      <div className="flex items-center gap-3 sm:gap-5">
        <h1 className="text-2xl font-semibold tracking-tight">Plan</h1>
        <Switch label="Choose a view" options={viewOptions} value={view} />
      </div>

      {/* Today, the arrows, and the day, week or month shown */}
      {/* One row on phones too: the title gives way (truncates) before anything wraps */}
      <div className="mt-4 flex items-center justify-between gap-2 sm:gap-3">
        <nav aria-label={navLabel} className="flex min-w-0 items-center gap-1">
        <Link href={todayHref} className={`mr-0.5 shrink-0 sm:mr-2 ${buttonClasses("secondary", "sm")}`}>
          Today
        </Link>

        {[previous, next].map((arrow, index) =>
          arrow.href ? (
            <Link key={arrow.label} href={arrow.href} aria-label={arrow.label} className={squareButton}>
              {index === 0 ? "‹" : "›"}
            </Link>
          ) : (
            <span key={arrow.label} aria-hidden="true" className={disabledSquareButton}>
              {index === 0 ? "‹" : "›"}
            </span>
          )
        )}

        <span className="ml-0.5 min-w-0 truncate text-base font-medium sm:ml-2 sm:text-lg">{title}</span>
        </nav>
        {extra && <div className="shrink-0">{extra}</div>}
      </div>
    </>
  );
}
