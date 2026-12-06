"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { createBothCalendars, createLogCalendar, createPlanCalendar } from "@/app/calendars/actions";
import { buttonClasses } from "@/components/button";
import OptionalTag from "@/components/optional-tag";

// Closing the card is remembered on this device
const STORAGE_KEY = "time-ledger:setup-card-closed";
// localStorage's own "storage" event only fires in other tabs, so this one tells this tab
const CHANGE_EVENT = "time-ledger:setup-card-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

// Storage can be unavailable (private browsing): then the card always shows
function readClosed() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function close() {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Can't remember it; it just closes until the page reloads
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

type SetupCalendarsCardProps = {
  hasPlan: boolean;
  hasLog: boolean;
  planCalendarName: string;
  // Where to come back to after creating a calendar
  returnTo: string;
};

// The Day page's offer to add the Plan and Log calendars. With neither, one button makes
// both; with one, the card offers the other. It goes away once both exist. The × hides it on this device for good
// (both calendars are on the Calendars page too).
export default function SetupCalendarsCard({ hasPlan, hasLog, planCalendarName, returnTo }: SetupCalendarsCardProps) {
  // The server can't know, so it leaves the card out; it appears once the page loads
  const closed = useSyncExternalStore(subscribe, readClosed, () => true);
  if (closed || (hasPlan && hasLog)) {
    return null;
  }
  const neither = !hasPlan && !hasLog;

  return (
    <section className="relative mt-6 rounded-xl border border-stone-200 bg-white px-5 py-4">
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        title="Don't show this again"
        className="absolute right-3 top-3 flex size-7 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75">
          <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
        </svg>
      </button>

      <p className="pr-8 text-sm font-medium text-stone-900">
        Start planning your day <OptionalTag />
      </p>
      <p className="mt-1 pr-6 text-sm text-stone-600">
        Time Register can add {neither ? "two calendars" : "a calendar"} to your Google account. Without
        {neither ? " them" : " it"}, the app still tracks the calendars you already use.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {!hasPlan && (
          <div className="rounded-lg border border-stone-200 p-3">
            <p className="text-sm font-medium">Plan calendar</p>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              Block out time ahead in {planCalendarName}. It shows here next to what you actually did,
              and you confirm it after.
            </p>
            {!neither && (
              <form action={createPlanCalendar} className="mt-3">
                <input type="hidden" name="return_to" value={returnTo} />
                <button className={buttonClasses("primary", "sm")}>Create Plan calendar</button>
              </form>
            )}
          </div>
        )}
        {!hasLog && (
          <div className="rounded-lg border border-stone-200 p-3">
            <p className="text-sm font-medium">Log calendar</p>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              Log time right here with + Add. It saves to Google and counts as done.
            </p>
            {!neither && (
              <form action={createLogCalendar} className="mt-3">
                <input type="hidden" name="return_to" value={returnTo} />
                <button className={buttonClasses("primary", "sm")}>Create Log calendar</button>
              </form>
            )}
          </div>
        )}
      </div>

      {neither && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <form action={createBothCalendars}>
            <input type="hidden" name="return_to" value={returnTo} />
            <button className={`${buttonClasses("primary")} w-full sm:w-auto`}>
              Create both
            </button>
          </form>
          <p className="text-center text-xs text-stone-500 sm:text-left">
            Only want one?{" "}
            <Link href="/calendars" className="font-medium text-accent hover:text-accent-hover">
              Calendars page
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
