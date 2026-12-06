"use server";

import { addDays, format, parseISO } from "date-fns";
import { revalidatePath } from "next/cache";
import { deleteGoogleEvent, GoogleApiError, insertGoogleEvent, withGoogleAccessToken } from "@/lib/google";
import { nameKey } from "@/lib/plan-blocks";
import { loggedSpans } from "@/lib/plan-confirm";
import { coverage } from "@/lib/plan-coverage";
import { createClient } from "@/lib/supabase/server";
import { syncCalendars } from "@/lib/sync-events";

export type ConfirmResult = { error?: string };

// Another time for "Change time": the day and "HH:MM" times in the user's time zone. An end
// earlier than the start means the next day.
export type OtherTime = { date: string; start: string; end: string; timeZone: string };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

// Every page shows the Inbox count, and Day, Week and the dashboard show done time
function revalidateAll() {
  revalidatePath("/", "layout");
}

// Sync now, so time copied to the Log calendar counts on the next render. A failure here
// isn't the confirm's failure: the header's sync will catch up.
async function syncNow(userId: string) {
  try {
    await syncCalendars(userId, { force: true });
  } catch (error) {
    console.error("Sync after confirming failed:", error);
  }
}

// Done: copy a passed Plan block to the Log calendar (at its own time, or another one) so it
// counts as done, and remember it's settled. The Plan event stays as the record of the plan.
// At its own time, only the parts not already logged in the same category are copied ("Add
// the rest"), so nothing counts twice. Their Log event ids are saved together, comma-separated.
export async function confirmPlanBlock(eventId: string, otherTime?: OtherTime): Promise<ConfirmResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sign in again, then try again." };
  }

  const [blockResult, settingsResult, categoriesResult] = await Promise.all([
    supabase.from("plan_blocks").select("title, start_at, end_at").eq("google_event_id", eventId).maybeSingle(),
    supabase.from("user_settings").select("log_calendar_id, time_zone").maybeSingle(),
    supabase.from("categories").select("id, name"),
  ]);
  if (blockResult.error || settingsResult.error || categoriesResult.error) {
    throw new Error((blockResult.error ?? settingsResult.error ?? categoriesResult.error)!.message);
  }
  const block = blockResult.data;
  if (!block) {
    return { error: "That Plan block wasn't found. It may have been deleted in Google Calendar." };
  }
  const logCalendarId = settingsResult.data?.log_calendar_id;
  if (!logCalendarId) {
    return { error: "Create your Log calendar first, on the Calendars page." };
  }
  const timeZone = otherTime?.timeZone || settingsResult.data?.time_zone || "UTC";

  // Same title as the block; tagged with its category when the title matches one, like time
  // logged in the app
  const category = categoriesResult.data.find((candidate) => nameKey(candidate.name) === nameKey(block.title));

  // The times to copy: the typed ones, or the parts of the block not logged yet
  let spans: { start: string; end: string }[];
  if (otherTime) {
    if (!DATE_PATTERN.test(otherTime.date) || !TIME_PATTERN.test(otherTime.start) || !TIME_PATTERN.test(otherTime.end)) {
      return { error: "Choose the times." };
    }
    if (otherTime.start === otherTime.end) {
      return { error: "The start and end times are the same." };
    }
    // "HH:MM" strings compare correctly as text
    const endDate =
      otherTime.end < otherTime.start ? format(addDays(parseISO(otherTime.date), 1), "yyyy-MM-dd") : otherTime.date;
    spans = [{ start: `${otherTime.date}T${otherTime.start}:00`, end: `${endDate}T${otherTime.end}:00` }];
  } else {
    const blockSpan = { startMs: Date.parse(block.start_at), endMs: Date.parse(block.end_at) };
    const logged = category ? await loggedSpans(supabase, category.id, blockSpan.startMs, blockSpan.endMs) : [];
    spans = coverage(blockSpan, logged).open.map((span) => ({
      start: new Date(span.startMs).toISOString(),
      end: new Date(span.endMs).toISOString(),
    }));
  }

  const logEventIds: string[] = [];
  try {
    for (const span of spans) {
      const id = await withGoogleAccessToken(user.id, (accessToken) =>
        insertGoogleEvent(accessToken, logCalendarId, {
          summary: category?.name ?? block.title,
          start: { dateTime: span.start, timeZone },
          end: { dateTime: span.end, timeZone },
          visibility: "private",
          ...(category ? { extendedProperties: { private: { timeLedgerCategoryId: category.id } } } : {}),
        })
      );
      if (!id) {
        return { error: "Sign in with Google again, then try again." };
      }
      logEventIds.push(id);
    }
  } catch (error) {
    if (error instanceof GoogleApiError && error.status === 403) {
      return { error: "Time Register needs permission to change events. Sign out and back in." };
    }
    if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) {
      return { error: "Your Log calendar wasn't found. Create it again on the Calendars page." };
    }
    throw error;
  }
  const logEventId = logEventIds.length > 0 ? logEventIds.join(",") : null;

  const { error } = await supabase
    .from("plan_confirmations")
    .upsert({ google_event_id: eventId, status: "done", log_event_id: logEventId }, { onConflict: "user_id,google_event_id" });
  if (error) {
    return { error: error.message };
  }

  await syncNow(user.id);
  revalidateAll();
  return {};
}

// Didn't happen: remember it's settled. Nothing changes in Google, and it stays counted as missed.
export async function skipPlanBlock(eventId: string): Promise<ConfirmResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("plan_confirmations")
    .upsert({ google_event_id: eventId, status: "skipped", log_event_id: null }, { onConflict: "user_id,google_event_id" });
  if (error) {
    return { error: error.message };
  }
  revalidateAll();
  return {};
}

// Already logged: what was logged in its category is all that happened. Nothing is copied;
// the part not logged counts as nothing, like Didn't happen.
export async function keepLoggedPlan(eventId: string): Promise<ConfirmResult> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("plan_confirmations")
    .upsert({ google_event_id: eventId, status: "done", log_event_id: null }, { onConflict: "user_id,google_event_id" });
  if (error) {
    return { error: error.message };
  }
  revalidateAll();
  return {};
}

// Undo any of them: take back the copy on the Log calendar (if Done made one) and put the block
// back to confirm
export async function undoPlanConfirmation(eventId: string): Promise<ConfirmResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sign in again, then try again." };
  }

  const [rowResult, settingsResult] = await Promise.all([
    supabase.from("plan_confirmations").select("log_event_id").eq("google_event_id", eventId).maybeSingle(),
    supabase.from("user_settings").select("log_calendar_id").maybeSingle(),
  ]);
  if (rowResult.error || settingsResult.error) {
    throw new Error((rowResult.error ?? settingsResult.error)!.message);
  }

  // Done may have made more than one copy (the parts not logged yet), saved comma-separated
  const logEventIds = (rowResult.data?.log_event_id ?? "").split(",").filter(Boolean);
  const logCalendarId = settingsResult.data?.log_calendar_id;
  if (logEventIds.length > 0 && logCalendarId) {
    try {
      await withGoogleAccessToken(user.id, async (accessToken) => {
        for (const logEventId of logEventIds) {
          try {
            await deleteGoogleEvent(accessToken, logCalendarId, logEventId);
          } catch (error) {
            // 404 or 410: already gone, which is what we wanted
            if (!(error instanceof GoogleApiError && (error.status === 404 || error.status === 410))) {
              throw error;
            }
          }
        }
        return true;
      });
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === 403) {
        return { error: "Time Register needs permission to change events. Sign out and back in." };
      }
      // 404 or 410: already gone, which is what we wanted
      if (!(error instanceof GoogleApiError && (error.status === 404 || error.status === 410))) {
        throw error;
      }
    }
  }

  const { error } = await supabase.from("plan_confirmations").delete().eq("google_event_id", eventId);
  if (error) {
    return { error: error.message };
  }

  if (logEventIds.length > 0) {
    await syncNow(user.id);
  }
  revalidateAll();
  return {};
}
