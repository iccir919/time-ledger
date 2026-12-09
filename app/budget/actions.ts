"use server";

import { addDays, format, parseISO } from "date-fns";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { syncCalendars, syncPlanBlocks } from "@/lib/sync-events";
import { directionOfKind, kindOf } from "@/lib/goals";
import {
  deleteGoogleEvent,
  getGoogleEventLink,
  GoogleApiError,
  insertGoogleEvent,
  updateGoogleEvent,
  withGoogleAccessToken,
} from "@/lib/google";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type GoalResult = { error?: string };

// Save one category's goal for one week (its hours). Which way it points comes from the
// category: a Goal points "at least", a Limit "at most"; Track only has none.
// null (an emptied field) removes the goal, and so does a goal of 0; a limit of 0 is kept
// ("none at all").
export async function saveGoal(weekStart: string, categoryId: string, hours: number | null): Promise<GoalResult> {
  if (!DATE_PATTERN.test(weekStart) || !categoryId || (hours !== null && !Number.isFinite(hours))) {
    return { error: "Couldn't save that goal." };
  }

  const supabase = await createClient();
  const { data: category } = await supabase.from("categories").select("kind").eq("id", categoryId).maybeSingle();
  const kind = kindOf(category?.kind);
  if (kind === "track" && hours !== null) {
    return { error: "This category is Track only. Make it a Goal or Limit on the Categories page first." };
  }
  const direction = directionOfKind(kind);

  const { error } =
    hours === null || (hours === 0 && direction === "at_least")
      ? await supabase
          .from("weekly_budgets")
          .delete()
          .eq("category_id", categoryId)
          .eq("week_start", weekStart)
      : await supabase.from("weekly_budgets").upsert(
          {
            category_id: categoryId,
            week_start: weekStart,
            // A week has 168 hours
            goal: Math.round(Math.min(168, Math.max(0, hours)) * 100) / 100,
            direction,
          },
          { onConflict: "category_id,week_start" }
        );

  if (error) {
    console.error("Could not save goal:", error.message);
    return { error: "Couldn't save. Try again." };
  }

  revalidatePath("/budget");
  return {};
}

// Save the day goal (or day limit) for one category on one day. null (an emptied field) removes
// it; 0 is kept, as a day off on purpose (or no time allowed, for a limit).
export async function saveDayPlan(
  date: string,
  categoryId: string,
  hours: number | null
): Promise<GoalResult> {
  if (!DATE_PATTERN.test(date) || !categoryId || (hours !== null && !Number.isFinite(hours))) {
    return { error: "Couldn't save that plan." };
  }

  const supabase = await createClient();

  const { error } =
    hours === null || hours < 0
      ? await supabase.from("daily_plans").delete().eq("category_id", categoryId).eq("plan_date", date)
      : await supabase.from("daily_plans").upsert(
          {
            category_id: categoryId,
            plan_date: date,
            // A day has 24 hours
            planned_hours: Math.round(Math.min(24, hours) * 100) / 100,
          },
          { onConflict: "category_id,plan_date" }
        );

  if (error) {
    console.error("Could not save day plan:", error.message);
    return { error: "Couldn't save. Try again." };
  }

  revalidatePath("/budget");
  revalidatePath("/dashboard");
  return {};
}

// Start a week with the previous week's goals
export async function copyLastWeekGoals(formData: FormData) {
  const weekStart = String(formData.get("week_start") ?? "");
  const previousWeekStart = String(formData.get("previous_week_start") ?? "");

  if (!DATE_PATTERN.test(weekStart) || !DATE_PATTERN.test(previousWeekStart)) {
    return;
  }

  const supabase = await createClient();
  const [{ data: previous, error }, { data: categories, error: categoriesError }] = await Promise.all([
    supabase.from("weekly_budgets").select("category_id, goal").eq("week_start", previousWeekStart),
    supabase.from("categories").select("id, kind"),
  ]);

  if (error || categoriesError) {
    throw new Error((error ?? categoriesError)!.message);
  }

  // Each goal comes over pointing the way its category is set now; Track only categories (and
  // 0h goals of Goal categories) are left out
  const kinds = new Map(categories.map((category) => [category.id, kindOf(category.kind)]));
  const copies = previous.filter((row) => {
    const kind = kinds.get(row.category_id) ?? "track";
    return kind === "limit" || (kind === "goal" && Number(row.goal) > 0);
  });

  if (copies.length === 0) {
    return;
  }

  const { error: copyError } = await supabase.from("weekly_budgets").upsert(
    copies.map((row) => ({
      category_id: row.category_id,
      goal: row.goal,
      direction: directionOfKind(kinds.get(row.category_id)!),
      week_start: weekStart,
    })),
    { onConflict: "category_id,week_start" }
  );

  if (copyError) {
    throw new Error(copyError.message);
  }

  revalidatePath("/budget");
}

const TIME_PATTERN = /^\d{2}:\d{2}$/;

export type BlockResult = { error?: string };

// The day after a "YYYY-MM-DD" date, e.g. "2026-11-30" -> "2026-12-01"
function nextDay(date: string) {
  return format(addDays(parseISO(date), 1), "yyyy-MM-dd");
}

// Plan blocks go to the Plan calendar; done time logged in the app goes to the Log calendar
export type BlockKind = "plan" | "done";

const CALENDAR_LABEL: Record<BlockKind, string> = { plan: "Plan", done: "Log" };

// The user and the calendar for this kind of block, or an error message to show
async function getWriteCalendar(kind: BlockKind) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Sign in again, then try again." } as const;
  }

  const { data, error } = await supabase
    .from("user_settings")
    .select("plan_calendar_id, log_calendar_id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  const calendarId = kind === "plan" ? data?.plan_calendar_id : data?.log_calendar_id;
  if (!calendarId) {
    return { error: `Create your ${CALENDAR_LABEL[kind]} calendar first, on the Calendars page.` } as const;
  }

  return { supabase, userId: user.id, calendarId };
}

// Save a block: a plan block to the Plan calendar, or done time to the Log calendar
// (kind = "plan" or "done"). Changes an existing one when block_id is set.
// Now as "YYYY-MM-DDTHH:MM" in a time zone, to compare with a typed day and time
function nowIn(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

// The event is titled with the category's name, tagged with its ID, and private.
// An end time earlier than the start means the block ends the next day.
export async function saveBlock(formData: FormData): Promise<BlockResult> {
  let kind: BlockKind = formData.get("kind") === "done" ? "done" : "plan";
  const blockId = String(formData.get("block_id") ?? "");
  const categoryId = String(formData.get("category_id") ?? "");
  const date = String(formData.get("date") ?? "");
  const startTime = String(formData.get("start") ?? "");
  const endTime = String(formData.get("end") ?? "");
  const timeZone = String(formData.get("time_zone") ?? "");

  if (!categoryId) {
    return { error: "Choose a category." };
  }
  if (!DATE_PATTERN.test(date) || !TIME_PATTERN.test(startTime) || !TIME_PATTERN.test(endTime)) {
    return { error: "Choose a day and times." };
  }
  if (endTime === startTime) {
    return { error: "The start and end times are the same." };
  }
  // Done means finished: time that isn't over yet is saved as a plan instead, to confirm in
  // the Inbox once it ends. An existing done entry can't be moved past now.
  const endsAt = `${endTime < startTime ? nextDay(date) : date}T${endTime}`;
  if (kind === "done" && endsAt > nowIn(timeZone || "UTC")) {
    if (blockId) {
      return { error: "Done time has to be over by now. Move the end time earlier." };
    }
    kind = "plan";
  }

  const target = await getWriteCalendar(kind);
  if ("error" in target) {
    return { error: target.error };
  }

  const { data: category, error: categoryError } = await target.supabase
    .from("categories")
    .select("name")
    .eq("id", categoryId)
    .maybeSingle();

  if (categoryError) {
    throw new Error(categoryError.message);
  }
  if (!category) {
    return { error: "That category doesn't exist anymore." };
  }

  // "HH:MM" strings compare correctly as text, e.g. "09:30" < "10:00"
  const endDate = endTime < startTime ? nextDay(date) : date;

  const event = {
    summary: category.name,
    start: { dateTime: `${date}T${startTime}:00`, timeZone },
    end: { dateTime: `${endDate}T${endTime}:00`, timeZone },
    visibility: "private" as const,
    extendedProperties: { private: { timeLedgerCategoryId: categoryId } },
  };

  try {
    const savedId = await withGoogleAccessToken(target.userId, (accessToken) =>
      blockId
        ? updateGoogleEvent(accessToken, target.calendarId, blockId, event)
        : insertGoogleEvent(accessToken, target.calendarId, event)
    );

    if (!savedId) {
      return { error: "Sign in with Google again, then try again." };
    }
  } catch (error) {
    if (error instanceof GoogleApiError && error.status === 403) {
      return { error: "Time Register needs permission to change events. Sign out and back in." };
    }
    if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) {
      return {
        error: blockId
          ? "That event wasn't found. It may have been deleted in Google Calendar."
          : `Your ${CALENDAR_LABEL[kind]} calendar wasn't found. Create it again on the Calendars page.`,
      };
    }
    throw error;
  }

  // Bring the change in now: logged time counts right away, and plans show right away
  if (kind === "done") {
    await syncAfterLogging(target.userId);
  } else {
    await syncPlanBlocks(target.userId);
  }

  revalidatePath("/budget");
  revalidatePath("/dashboard");
  return {};
}

// Sync now, so a change to logged time shows on the next render. A failure here isn't
// the save's failure: the header's sync will catch up.
async function syncAfterLogging(userId: string) {
  try {
    await syncCalendars(userId, { force: true });
  } catch (error) {
    console.error("Sync after logging failed:", error);
  }
}

// Delete a plan block or a logged done event
export async function deleteBlock(blockId: string, kind: BlockKind): Promise<BlockResult> {
  if (!blockId) {
    return { error: "Nothing to delete." };
  }

  const target = await getWriteCalendar(kind);
  if ("error" in target) {
    return { error: target.error };
  }

  try {
    const done = await withGoogleAccessToken(target.userId, async (accessToken) => {
      await deleteGoogleEvent(accessToken, target.calendarId, blockId);
      return true;
    });

    if (!done) {
      return { error: "Sign in with Google again, then try again." };
    }
  } catch (error) {
    if (error instanceof GoogleApiError && error.status === 403) {
      return { error: "Time Register needs permission to change events. Sign out and back in." };
    }
    // 404 or 410: it's already gone, which is what we wanted
    if (!(error instanceof GoogleApiError && (error.status === 404 || error.status === 410))) {
      throw error;
    }
  }

  // Bring the change in now, so it shows on the next render
  if (kind === "done") {
    await syncAfterLogging(target.userId);
  } else {
    await syncPlanBlocks(target.userId);
  }

  revalidatePath("/budget");
  revalidatePath("/dashboard");
  return {};
}
export type EventCategoryResult = { error?: string };

// Give an event from one of the user's other calendars a category (or none). Only the app's
// copy changes; sync keeps a category picked here, since these events never carry one of their own.
export async function setEventCategory(eventId: string, categoryId: string | null): Promise<EventCategoryResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ category_id: categoryId }).eq("id", eventId);
  if (error) {
    return { error: error.message };
  }
  revalidatePath("/budget");
  revalidatePath("/dashboard");
  revalidatePath("/trends");
  revalidatePath("/inbox");
  return {};
}

export type EventLinkResult = { url?: string; error?: string };

// The link to an event in Google Calendar, asked of Google when the details window opens:
// Google's own link is the one that reliably opens the event
export async function getEventLink(eventId: string): Promise<EventLinkResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "You're signed out." };
  }

  const { data: event, error } = await supabase
    .from("events")
    .select("google_event_id, calendar:tracked_calendars(google_calendar_id)")
    .eq("id", eventId)
    .maybeSingle();
  if (error || !event?.calendar) {
    return { error: "Couldn't find this event." };
  }
  const calendarId = event.calendar.google_calendar_id;

  try {
    const url = await withGoogleAccessToken(user.id, (accessToken) =>
      getGoogleEventLink(accessToken, calendarId, event.google_event_id)
    );
    if (!url) {
      return { error: "Reconnect Google to open events." };
    }
    // Google opens links in the browser's first signed-in Google account. When that's a
    // different account, it can't find the event; authuser picks the right one.
    return { url: user.email ? `${url}${url.includes("?") ? "&" : "?"}authuser=${encodeURIComponent(user.email)}` : url };
  } catch (linkError) {
    if (linkError instanceof GoogleApiError) {
      return { error: "Couldn't find this event in Google Calendar." };
    }
    throw linkError;
  }
}
