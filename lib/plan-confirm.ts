import "server-only";
import { cache } from "react";
import { nameKey } from "@/lib/plan-blocks";
import { coverage, spanHours, type Span } from "@/lib/plan-coverage";
import { createClient } from "@/lib/supabase/server";
import { getWeek } from "@/lib/week";

// A Plan block whose time has passed this week and that hasn't been confirmed yet: it counts
// as done only once the user taps Done (or picks another time), and as missed until then.
// Done time already logged in the same category covers part of it; only the rest is asked about.
export type ToConfirm = {
  id: string;
  title: string;
  color: string;
  // The category whose name matches the title, if any
  categoryId: string | null;
  startMs: number;
  endMs: number;
  // In the user's time zone, for "Change time": "2026-12-02", "14:15", "15:45" (the first
  // part not logged yet, when some of it is)
  date: string;
  start: string;
  end: string;
  // "Today, 2:15 to 3:45 PM" or "Tue, 8:45 to 10:30 PM"
  label: string;
  // The parts already logged in the same category, and the parts still open
  logged: Span[];
  open: Span[];
  // "1:45 to 2:30 PM", "3:30 to 3:45 PM and 4:45 to 5 PM" (empty when nothing is logged)
  loggedLabel: string;
  openLabel: string;
  openHours: number;
};

// A plan this week that was fully covered by logged time, so it settled itself
export type CoveredPlan = { id: string; title: string; color: string; label: string };

const GRAY = "#78716c";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Done time in one category between two moments (from visible calendars, categorized events)
export async function loggedSpans(supabase: Supabase, categoryId: string, fromMs: number, toMs: number) {
  const { data, error } = await supabase
    .from("events")
    .select("start_at, end_at, tracked_calendars!inner(hidden)")
    .eq("tracked_calendars.hidden", false)
    .eq("category_id", categoryId)
    .lt("start_at", new Date(toMs).toISOString())
    .gt("end_at", new Date(fromMs).toISOString());
  if (error) {
    throw new Error(error.message);
  }
  return data.map((event) => ({ startMs: Date.parse(event.start_at), endMs: Date.parse(event.end_at) }));
}

// The passed Plan blocks this week (since Monday) with no confirmation saved, oldest first:
// those still to confirm, and those fully covered by logged time. Empty without a Plan calendar.
// Cached for one request, since the header, the page and its bars all ask.
export const loadPlanReview = cache(async (): Promise<{ toConfirm: ToConfirm[]; covered: CoveredPlan[] }> => {
  const empty = { toConfirm: [], covered: [] };
  const supabase = await createClient();
  const { data: settings } = await supabase
    .from("user_settings")
    .select("plan_calendar_id, plan_calendar_missing, time_zone")
    .maybeSingle();
  if (!settings?.plan_calendar_id || settings.plan_calendar_missing) {
    return empty;
  }
  const timeZone = settings.time_zone ?? "UTC";
  const week = getWeek(timeZone);
  const now = new Date();

  const [blocksResult, confirmedResult, categoriesResult, eventsResult] = await Promise.all([
    supabase
      .from("plan_blocks")
      .select("google_event_id, title, start_at, end_at")
      .gte("start_at", week.start.toISOString())
      .lte("end_at", now.toISOString())
      .order("start_at"),
    supabase.from("plan_confirmations").select("google_event_id"),
    supabase.from("categories").select("id, name, color"),
    // Done time this week, to see which plans it already covers
    supabase
      .from("events")
      .select("category_id, start_at, end_at, tracked_calendars!inner(hidden)")
      .eq("tracked_calendars.hidden", false)
      .not("category_id", "is", null)
      .gt("end_at", week.start.toISOString())
      .lt("start_at", now.toISOString()),
  ]);
  if (blocksResult.error || confirmedResult.error || categoriesResult.error || eventsResult.error) {
    console.error(
      "Could not load Plan blocks to confirm:",
      blocksResult.error ?? confirmedResult.error ?? categoriesResult.error ?? eventsResult.error
    );
    return empty;
  }

  const confirmed = new Set(confirmedResult.data.map((row) => row.google_event_id));
  const categoryOf = new Map(categoriesResult.data.map((category) => [nameKey(category.name), category]));
  const loggedByCategory = new Map<string, Span[]>();
  for (const event of eventsResult.data) {
    if (!event.category_id) {
      continue;
    }
    const spans = loggedByCategory.get(event.category_id) ?? [];
    spans.push({ startMs: Date.parse(event.start_at), endMs: Date.parse(event.end_at) });
    loggedByCategory.set(event.category_id, spans);
  }

  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" });
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const today = dateFormat.format(now);
  // "2:15 to 3:45 PM", or "11:30 AM to 1 PM" when the halves differ
  const range = (startMs: number, endMs: number) => {
    const clean = (ms: number) => timeFormat.format(ms).replace(/[  ]/g, " ").replace(":00", "");
    const start = clean(startMs);
    const end = clean(endMs);
    const startHalf = start.slice(-2);
    return end.endsWith(startHalf) ? `${start.slice(0, -3)} to ${end}` : `${start} to ${end}`;
  };
  const rangesLabel = (spans: Span[]) => spans.map((span) => range(span.startMs, span.endMs)).join(" and ");

  const toConfirm: ToConfirm[] = [];
  const covered: CoveredPlan[] = [];
  for (const block of blocksResult.data) {
    if (confirmed.has(block.google_event_id)) {
      continue;
    }
    const startMs = Date.parse(block.start_at);
    const endMs = Date.parse(block.end_at);
    const category = categoryOf.get(nameKey(block.title));
    const color = category?.color ?? GRAY;
    const label = `${dateFormat.format(startMs) === today ? "Today" : dayFormat.format(startMs)}, ${range(startMs, endMs)}`;
    const { logged, open } = category
      ? coverage({ startMs, endMs }, loggedByCategory.get(category.id) ?? [])
      : { logged: [], open: [{ startMs, endMs }] };

    if (open.length === 0) {
      covered.push({ id: block.google_event_id, title: block.title, color, label });
      continue;
    }

    // Change time starts at the first part not logged yet
    const first = open[0];
    toConfirm.push({
      id: block.google_event_id,
      title: block.title,
      color,
      categoryId: category?.id ?? null,
      startMs,
      endMs,
      date: dateFormat.format(first.startMs),
      start: clockFormat.format(first.startMs),
      end: clockFormat.format(first.endMs),
      label,
      logged,
      open,
      loggedLabel: rangesLabel(logged),
      openLabel: rangesLabel(open),
      openHours: spanHours(open),
    });
  }

  return { toConfirm, covered };
});

// Just the Plan blocks still to confirm
export async function loadToConfirm(): Promise<ToConfirm[]> {
  return (await loadPlanReview()).toConfirm;
}
