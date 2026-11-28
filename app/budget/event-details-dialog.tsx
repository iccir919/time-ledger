"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { buttonClasses } from "@/components/button";
import CategorySelect, { type CategoryGroup } from "@/components/category-select";
import { getEventLink, setEventCategory } from "./actions";
import type { EventDetails } from "./week-calendar";

type EventDetailsDialogProps = {
  title: string;
  // "Fri, Nov 27 · 8:00 – 9:00 AM"
  when: string;
  categoryId: string | null;
  details: EventDetails;
  groups: CategoryGroup[];
  onClose: () => void;
};

// What opens when you click an event from one of your other calendars. Its title and times
// belong to Google Calendar, so they're shown, not edited, with a link to change them there.
// The category is the app's own, so it can change here.
export default function EventDetailsDialog({ title, when, categoryId, details, groups, onClose }: EventDetailsDialogProps) {
  const [error, setError] = useState("");
  const [isSaving, startSaving] = useTransition();
  // Google's link to the event, asked for when the window opens
  const [link, setLink] = useState<{ url?: string; error?: string } | null>(null);
  useEffect(() => {
    let current = true;
    getEventLink(details.eventId).then(
      (result) => current && setLink(result),
      () => current && setLink({ error: "Couldn't reach Google Calendar." })
    );
    return () => {
      current = false;
    };
  }, [details.eventId]);

  // Close with the Escape key
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const picked = String(new FormData(event.currentTarget).get("category_id") ?? "");
    // Nothing changed: just close
    if (picked === (categoryId ?? "")) {
      onClose();
      return;
    }
    setError("");
    startSaving(async () => {
      const result = await setEventCategory(details.eventId, picked || null);
      if (result.error) {
        setError(result.error);
        return;
      }
      onClose();
    });
  }

  return (
    // The dark backdrop. Clicking it (but not the box) closes the window.
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/30 px-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-details-title"
        className="w-full max-w-sm rounded-xl border border-stone-200 bg-white p-6 shadow-lg"
      >
        <h2 id="event-details-title" className="font-semibold break-words">
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-stone-500">{when}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <dl className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-y-3 text-sm">
            <dt className="text-stone-500">Calendar</dt>
            <dd className="truncate">{details.calendarName || "Google Calendar"}</dd>
            <dt className="text-stone-500">Category</dt>
            <dd>
              <CategorySelect
                name="category_id"
                groups={groups}
                defaultValue={categoryId ?? ""}
                placeholder="No category"
                ariaLabel="Category"
              />
            </dd>
          </dl>
          <p className="text-xs text-stone-400">Times and title come from Google Calendar. Change them there.</p>

          {error && <p className="text-sm text-red-700">{error}</p>}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-3 pt-2">
            {link?.url ? (
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-accent hover:underline"
              >
                Open in Google Calendar ↗
              </a>
            ) : (
              <span className="text-sm text-stone-400">{link?.error ?? "Open in Google Calendar ↗"}</span>
            )}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={onClose} className={buttonClasses("secondary")}>
                Cancel
              </button>
              <button disabled={isSaving} className={buttonClasses("primary")}>
                {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
