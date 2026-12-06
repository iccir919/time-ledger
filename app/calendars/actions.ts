"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { syncPlanBlocks, syncSoon } from "@/lib/sync-events";
import {
  createGoogleCalendar,
  getGoogleTimeZone,
  GoogleApiError,
  listGoogleCalendars,
  withGoogleAccessToken,
  deleteGoogleCalendar,
} from "@/lib/google";
import { LOG_CALENDAR_NAME } from "@/lib/log-calendar";
import { PLAN_CALENDAR_NAME } from "@/lib/plan-calendar";

// The app's own calendars (Plan and Log) aren't in the "Your calendars" list, so these
// two actions refuse to change them.
async function appCalendarIds(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase
    .from("user_settings")
    .select("plan_calendar_id, log_calendar_id")
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return [data?.plan_calendar_id, data?.log_calendar_id].filter(Boolean);
}

function revalidateEverywhere() {
  revalidatePath("/calendars");
  revalidatePath("/budget");
  revalidatePath("/dashboard");
  revalidatePath("/inbox");
  revalidatePath("/trends");
}

export type SaveResult = { error?: string };

// Check or uncheck one of the user's calendars, like Google Calendar's checkboxes. Unchecking
// hides it: its saved events stay (and keep syncing) but stop counting anywhere. Checking it
// again brings them back, with its default category. A calendar checked for the first time
// syncs from the account's tracking start, like the others.
export async function setCalendarTracked(
  calendarId: string,
  name: string,
  tracked: boolean
): Promise<SaveResult> {
  const supabase = await createClient();

  if ((await appCalendarIds(supabase)).includes(calendarId)) {
    return { error: "This calendar belongs to Time Register." };
  }

  const { error } = tracked
    ? // Only these columns, so a saved default category is kept
      await supabase
        .from("tracked_calendars")
        .upsert({ google_calendar_id: calendarId, name, hidden: false }, { onConflict: "user_id,google_calendar_id" })
    : await supabase.from("tracked_calendars").update({ hidden: true }).eq("google_calendar_id", calendarId);

  if (error) {
    return { error: error.message };
  }

  if (tracked) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await syncSoon(user.id);
    }
  }

  revalidateEverywhere();
  return {};
}

// Pick (or clear, with null) the category a tracked calendar's events get automatically.
// Picking one also sorts that calendar's events still waiting in the Inbox, so checking a
// calendar and giving it a category leaves nothing to sort. Events already sorted keep theirs.
export async function setDefaultCategory(calendarId: string, categoryId: string | null): Promise<SaveResult> {
  const supabase = await createClient();

  if ((await appCalendarIds(supabase)).includes(calendarId)) {
    return { error: "This calendar belongs to Time Register." };
  }

  const { data: updated, error } = await supabase
    .from("tracked_calendars")
    .update({ default_category_id: categoryId })
    .eq("google_calendar_id", calendarId)
    .select("id");

  if (error) {
    return { error: error.message };
  }

  if (categoryId && updated.length > 0) {
    const { error: eventsError } = await supabase
      .from("events")
      .update({ category_id: categoryId })
      .in(
        "tracked_calendar_id",
        updated.map((row) => row.id)
      )
      .is("category_id", null);
    if (eventsError) {
      return { error: eventsError.message };
    }
  }

  revalidateEverywhere();
  return {};
}

// Where to send the user after a Plan or Log calendar action, with a status added
// (?plan=created, ?log=created). Only paths inside the app are allowed, so a form can't
// redirect somewhere else.
function backTo(formData: FormData, status: string, which: "plan" | "log" = "plan") {
  const requested = String(formData.get("return_to") ?? "");
  const path = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/calendars";
  const url = new URL(path, "http://localhost");
  url.searchParams.set(which, status);
  return `${url.pathname}${url.search}`;
}

type Supabase = Awaited<ReturnType<typeof createClient>>;
// "needs_permission": the user hasn't approved the permission to create calendars yet
type CreateStatus = "created" | "needs_permission";

// The saved calendar if it's still in the user's Google account, or a new one with this name.
// Null when Google needs the user to sign in again or approve the permission.
async function findOrCreateCalendar(userId: string, existingId: string | null, name: string) {
  try {
    return await withGoogleAccessToken(userId, async (accessToken) => {
      if (existingId) {
        const calendars = await listGoogleCalendars(accessToken);
        if (calendars.some((calendar) => calendar.id === existingId)) {
          return existingId;
        }
      }

      const timeZone = await getGoogleTimeZone(accessToken);
      return await createGoogleCalendar(accessToken, name, timeZone);
    });
  } catch (error) {
    // 403: the user hasn't approved the permission to create calendars yet
    if (error instanceof GoogleApiError && error.status === 403) {
      return null;
    }
    throw error;
  }
}

// Set up the "Time Register Plan" calendar in the user's Google account.
// If it already exists, keep using it instead of making a second one.
async function setUpPlanCalendar(supabase: Supabase, userId: string): Promise<CreateStatus> {
  const { data: settings, error } = await supabase
    .from("user_settings")
    .select("plan_calendar_id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const calendarId = await findOrCreateCalendar(userId, settings?.plan_calendar_id ?? null, PLAN_CALENDAR_NAME);
  if (!calendarId) {
    return "needs_permission";
  }

  const { error: saveError } = await supabase
    .from("user_settings")
    .upsert(
      {
        plan_calendar_id: calendarId,
        // A new Plan calendar: its blocks get stored fresh by the sync below
        plan_synced_from: null,
        plan_synced_until: null,
        plan_calendar_missing: false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

  if (saveError) {
    throw new Error(saveError.message);
  }

  await supabase.from("plan_blocks").delete().eq("user_id", userId);
  await syncPlanBlocks(userId);
  return "created";
}

// Set up the "Time Register Log" calendar in the user's Google account, for done time logged
// in the app, and track it so its events count. If it already exists, keep using it.
async function setUpLogCalendar(supabase: Supabase, userId: string): Promise<CreateStatus> {
  const { data: settings, error } = await supabase
    .from("user_settings")
    .select("log_calendar_id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const existingId = settings?.log_calendar_id ?? null;
  const calendarId = await findOrCreateCalendar(userId, existingId, LOG_CALENDAR_NAME);
  if (!calendarId) {
    return "needs_permission";
  }

  const { error: saveError } = await supabase
    .from("user_settings")
    .upsert(
      { log_calendar_id: calendarId, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );

  if (saveError) {
    throw new Error(saveError.message);
  }

  // An old Log calendar that was deleted in Google: stop tracking it (its saved events go with it)
  if (existingId && existingId !== calendarId) {
    const { error: oldError } = await supabase
      .from("tracked_calendars")
      .delete()
      .eq("google_calendar_id", existingId);
    if (oldError) {
      throw new Error(oldError.message);
    }
  }

  // Track it, so time logged in it counts as done
  const { error: trackError } = await supabase
    .from("tracked_calendars")
    .upsert(
      { google_calendar_id: calendarId, name: LOG_CALENDAR_NAME },
      { onConflict: "user_id,google_calendar_id" }
    );

  if (trackError) {
    throw new Error(trackError.message);
  }
  // Bring its events in on the next sync, even if one just ran
  await syncSoon(userId);
  return "created";
}

// Create the Plan calendar, then go back to the form's return_to (or the Calendars page)
export async function createPlanCalendar(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return;
  }

  const status = await setUpPlanCalendar(supabase, user.id);
  revalidateEverywhere();
  // The Calendars page is the one that explains a missing permission
  redirect(status === "created" ? backTo(formData, status) : "/calendars?plan=needs_permission");
}

// Delete the Plan calendar and all its blocks from Google, then forget it
export async function deletePlanCalendar() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return;
  }

  const { data: settings, error } = await supabase
    .from("user_settings")
    .select("plan_calendar_id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const calendarId = settings?.plan_calendar_id;
  if (!calendarId) {
    redirect("/calendars");
  }

  let deleted: boolean | null;
  try {
    deleted = await withGoogleAccessToken(user.id, async (accessToken) => {
      await deleteGoogleCalendar(accessToken, calendarId);
      return true;
    });
  } catch (error) {
    if (error instanceof GoogleApiError && error.status === 404) {
      // Already deleted in Google, so there's nothing left to remove
      deleted = true;
    } else if (error instanceof GoogleApiError && error.status === 403) {
      redirect("/calendars?plan=needs_permission");
    } else {
      throw error;
    }
  }

  if (!deleted) {
    redirect("/calendars?plan=needs_permission");
  }

  const { error: clearError } = await supabase
    .from("user_settings")
    .update({
      plan_calendar_id: null,
      plan_synced_from: null,
      plan_synced_until: null,
      plan_calendar_missing: false,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", user.id);

  if (clearError) {
    throw new Error(clearError.message);
  }

  // Its stored blocks go too
  const { error: blocksError } = await supabase.from("plan_blocks").delete().eq("user_id", user.id);
  if (blocksError) {
    throw new Error(blocksError.message);
  }

  revalidatePath("/calendars");
  revalidatePath("/budget");
  redirect("/calendars?plan=deleted");
}

// Create the Log calendar, then go back to the form's return_to (or the Calendars page)
export async function createLogCalendar(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return;
  }

  const status = await setUpLogCalendar(supabase, user.id);
  revalidateEverywhere();
  redirect(status === "created" ? backTo(formData, status, "log") : "/calendars?log=needs_permission");
}

// "Create both": the Plan calendar, then the Log calendar, reusing either if it already exists.
// If Google needs permission first, go to the Calendars page, which explains it.
export async function createBothCalendars(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return;
  }

  const planStatus = await setUpPlanCalendar(supabase, user.id);
  const logStatus = planStatus === "created" ? await setUpLogCalendar(supabase, user.id) : planStatus;
  revalidateEverywhere();

  if (logStatus === "needs_permission") {
    redirect("/calendars?plan=needs_permission");
  }
  const back = new URL(backTo(formData, "created"), "http://localhost");
  back.searchParams.set("log", "created");
  redirect(`${back.pathname}${back.search}`);
}

// Delete the Log calendar and everything logged in it from Google, stop tracking it,
// and forget it. The time logged there stops counting.
export async function deleteLogCalendar() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return;
  }

  const { data: settings, error } = await supabase
    .from("user_settings")
    .select("log_calendar_id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const calendarId = settings?.log_calendar_id;
  if (!calendarId) {
    redirect("/calendars");
  }

  let deleted: boolean | null;
  try {
    deleted = await withGoogleAccessToken(user.id, async (accessToken) => {
      await deleteGoogleCalendar(accessToken, calendarId);
      return true;
    });
  } catch (error) {
    if (error instanceof GoogleApiError && error.status === 404) {
      // Already deleted in Google, so there's nothing left to remove
      deleted = true;
    } else if (error instanceof GoogleApiError && error.status === 403) {
      redirect("/calendars?log=needs_permission");
    } else {
      throw error;
    }
  }

  if (!deleted) {
    redirect("/calendars?log=needs_permission");
  }

  // Stop tracking it (its saved events go with it)
  const { error: untrackError } = await supabase
    .from("tracked_calendars")
    .delete()
    .eq("google_calendar_id", calendarId);

  if (untrackError) {
    throw new Error(untrackError.message);
  }

  const { error: clearError } = await supabase
    .from("user_settings")
    .update({ log_calendar_id: null, updated_at: new Date().toISOString() })
    .eq("user_id", user.id);

  if (clearError) {
    throw new Error(clearError.message);
  }

  revalidatePath("/calendars");
  revalidatePath("/budget");
  revalidatePath("/dashboard");
  redirect("/calendars?log=deleted");
}