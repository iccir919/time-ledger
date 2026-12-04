import "server-only";
import { nameKey } from "@/lib/plan-blocks";
import { createClient } from "@/lib/supabase/server";
import { getWeek } from "@/lib/week";

// A Plan block whose time has passed this week and that hasn't been confirmed yet: it counts
// as done only once the user taps Done (or picks another time), and as missed until then
export type ToConfirm = {
  id: string;
  title: string;
  color: string;
  startMs: number;
  endMs: number;
  // In the user's time zone, for "Change time": "2026-12-02", "14:15", "15:45"
  date: string;
  start: string;
  end: string;
  // "Today, 2:15 to 3:45 PM" or "Tue, 8:45 to 10:30 PM"
  label: string;
};

const GRAY = "#78716c";

// The Plan blocks still to confirm, oldest first: ended since the start of this week (Monday),
// with no confirmation saved. Empty without a Plan calendar.
export async function loadToConfirm(): Promise<ToConfirm[]> {
  const supabase = await createClient();
  const { data: settings } = await supabase
    .from("user_settings")
    .select("plan_calendar_id, plan_calendar_missing, time_zone")
    .maybeSingle();
  if (!settings?.plan_calendar_id || settings.plan_calendar_missing) {
    return [];
  }
  const timeZone = settings.time_zone ?? "UTC";
  const week = getWeek(timeZone);
  const now = new Date();

  const [blocksResult, confirmedResult, categoriesResult] = await Promise.all([
    supabase
      .from("plan_blocks")
      .select("google_event_id, title, start_at, end_at")
      .gte("start_at", week.start.toISOString())
      .lte("end_at", now.toISOString())
      .order("start_at"),
    supabase.from("plan_confirmations").select("google_event_id"),
    supabase.from("categories").select("name, color"),
  ]);
  if (blocksResult.error || confirmedResult.error || categoriesResult.error) {
    console.error(
      "Could not load Plan blocks to confirm:",
      blocksResult.error ?? confirmedResult.error ?? categoriesResult.error
    );
    return [];
  }

  const confirmed = new Set(confirmedResult.data.map((row) => row.google_event_id));
  const colorOf = new Map(categoriesResult.data.map((category) => [nameKey(category.name), category.color]));

  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" });
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const today = dateFormat.format(now);
  // "2:15 to 3:45 PM", or "11:30 AM to 1 PM" when the halves differ
  const range = (startMs: number, endMs: number) => {
    const clean = (ms: number) => timeFormat.format(ms).replace(/[  ]/g, " ").replace(":00", "");
    const start = clean(startMs);
    const end = clean(endMs);
    const startHalf = start.slice(-2);
    return end.endsWith(startHalf) ? `${start.slice(0, -3)} to ${end}` : `${start} to ${end}`;
  };

  return blocksResult.data
    .filter((block) => !confirmed.has(block.google_event_id))
    .map((block) => {
      const startMs = Date.parse(block.start_at);
      const endMs = Date.parse(block.end_at);
      const date = dateFormat.format(startMs);
      return {
        id: block.google_event_id,
        title: block.title,
        color: colorOf.get(nameKey(block.title)) ?? GRAY,
        startMs,
        endMs,
        date,
        start: clockFormat.format(startMs),
        end: clockFormat.format(endMs),
        label: `${date === today ? "Today" : dayFormat.format(startMs)}, ${range(startMs, endMs)}`,
      };
    });
}

// For Plan blocks confirmed as Done: how long the copy on the Log calendar is, in ms, by the
// Plan event's id. A block confirmed at another time ("did 1h of the 1.5h") then counts toward
// the plan only for what was done, so the rest doesn't linger as plan still to go.
export async function loadConfirmedLengths(): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data: confirmed, error } = await supabase
    .from("plan_confirmations")
    .select("google_event_id, log_event_id")
    .eq("status", "done")
    .not("log_event_id", "is", null);
  if (error || !confirmed || confirmed.length === 0) {
    if (error) {
      console.error("Could not load confirmed Plan blocks:", error);
    }
    return new Map();
  }

  const { data: logged, error: loggedError } = await supabase
    .from("events")
    .select("google_event_id, start_at, end_at")
    .in(
      "google_event_id",
      confirmed.map((row) => row.log_event_id!)
    );
  if (loggedError) {
    console.error("Could not load logged copies of Plan blocks:", loggedError);
    return new Map();
  }

  const lengthByLogId = new Map(
    (logged ?? []).map((event) => [event.google_event_id, Date.parse(event.end_at) - Date.parse(event.start_at)])
  );
  const lengths = new Map<string, number>();
  for (const row of confirmed) {
    const length = lengthByLogId.get(row.log_event_id!);
    if (length !== undefined) {
      lengths.set(row.google_event_id, length);
    }
  }
  return lengths;
}

// A Plan block's end for counting hours: a block confirmed as Done counts only as long as its
// logged copy (never longer than the block itself). Drawing still uses the real end.
export function countedEnd(id: string, startMs: number, endMs: number, lengths: Map<string, number>) {
  const length = lengths.get(id);
  return length === undefined ? endMs : Math.min(endMs, startMs + length);
}
