import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { ConfirmList } from "@/components/confirm-plan";
import { formatHours, hoursBetween } from "@/lib/hours";
import { loadPlanReview, type CoveredPlan, type ToConfirm } from "@/lib/plan-confirm";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { formatWeekRange, getWeek } from "@/lib/week";
import InboxWeek, { type InboxCategoryGroup, type InboxRow } from "./inbox-week";

// More than this many events to sort at once is unlikely; this keeps one page from getting huge
const MAX_EVENTS = 1000;
// How many categorized events to look through for suggestions, at most
const MAX_HISTORY = 10_000;
const PAGE_SIZE = 1000;

export default async function InboxPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  // Sync first so the inbox matches Google
  let sync: SyncResult | null = null;
  try {
    sync = await loadCalendarContext(user.id);
  } catch (error) {
    console.error("Sync failed:", error);
  }

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />

      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
        <p className="mt-2 text-stone-600">Planned blocks to confirm, and events that still need a category.</p>

        {sync === null && (
          <p className="mt-10 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Couldn&apos;t sync with Google Calendar right now. Try refreshing the page.
          </p>
        )}

        {sync?.status === "reconnect" && <ReconnectGoogle />}

        {sync?.status === "ok" && <InboxSections timeZone={sync.timeZone} />}
      </main>
    </div>
  );
}

// The two groups' headings look alike: a title and a count
function GroupHeading({ title, count }: { title: string; count: number }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-700">
      {title}
      <span className="min-w-5 rounded-full bg-stone-100 px-1.5 text-center text-xs leading-5 text-stone-600">
        {count}
      </span>
    </h2>
  );
}

// Both groups. "Inbox zero" shows only when neither has anything; otherwise a group with
// nothing in it is simply left out.
async function InboxSections({ timeZone }: { timeZone: string }) {
  const { toConfirm, covered } = await loadPlanReview();
  return (
    <>
      <ConfirmSection blocks={toConfirm} covered={covered} />
      <InboxList timeZone={timeZone} hideEmpty={toConfirm.length > 0} />
    </>
  );
}

// "Did these planned blocks happen?": Plan blocks from this week whose time has passed, until
// each is answered. Plans fully covered by time logged in their category settle themselves and
// are only listed under "Show". Hidden when nothing is waiting.
function ConfirmSection({ blocks, covered }: { blocks: ToConfirm[]; covered: CoveredPlan[] }) {
  if (blocks.length === 0) {
    return null;
  }
  return (
    <section className="mt-10">
      <GroupHeading title="Did these planned blocks happen?" count={blocks.length} />
      <p className="mt-1 text-sm text-stone-500">From your Plan calendar. Done copies the time to your Log calendar.</p>
      <div className="mt-3 rounded-xl border border-stone-200 bg-white px-4">
        <ConfirmList blocks={blocks} />
      </div>
      {covered.length > 0 && (
        <details className="group mt-2.5 text-sm text-stone-500">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            {covered.length === 1 ? "1 more planned block was" : `${covered.length} more planned blocks were`} already
            logged, so {covered.length === 1 ? "it's" : "they're"} settled.{" "}
            <span className="font-medium text-accent group-open:hidden">Show</span>
            <span className="hidden font-medium text-accent group-open:inline">Hide</span>
          </summary>
          <ul className="mt-2 space-y-1.5 pl-1">
            {covered.map((plan) => (
              <li key={plan.id} className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: plan.color }} />
                <span className="text-stone-700">{plan.title}</span>
                <span className="ml-auto tabular-nums">Planned {plan.label}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

type InboxEvent = {
  id: string;
  title: string | null;
  start_at: string;
  end_at: string;
  calendar: { name: string } | null;
};

// Every event that still needs a category, newest week first. Within a week, events that
// share a title (like a recurring "code" block) are grouped so one choice sorts them all.
// hideEmpty: leave out "Inbox zero" when the Plan blocks above still need answers
async function InboxList({ timeZone, hideEmpty = false }: { timeZone: string; hideEmpty?: boolean }) {
  const supabase = await createClient();

  const [eventsResult, groupsResult, allEventsResult] = await Promise.all([
    supabase
      .from("events")
      .select("id, title, start_at, end_at, calendar:tracked_calendars!inner(name, hidden)")
      .eq("calendar.hidden", false)
      .is("category_id", null)
      .order("start_at", { ascending: false })
      .limit(MAX_EVENTS),
    supabase
      .from("category_groups")
      .select("id, name, categories(id, name, color)")
      .order("sort_order")
      .order("sort_order", { referencedTable: "categories" }),
    // Whether there are any events at all, sorted or not
    supabase
      .from("events")
      .select("id, tracked_calendars!inner(hidden)", { count: "exact", head: true })
      .eq("tracked_calendars.hidden", false),
  ]);

  if (eventsResult.error) {
    throw new Error(eventsResult.error.message);
  }
  if (groupsResult.error) {
    throw new Error(groupsResult.error.message);
  }

  const events: InboxEvent[] = eventsResult.data;
  const categoryGroups: InboxCategoryGroup[] = groupsResult.data;

  // No events at all: don't claim everything is sorted
  if (!allEventsResult.count) {
    return (
      <section className="mt-10 rounded-xl border border-stone-200 bg-white p-8 text-center">
        <p className="font-semibold">No events yet</p>
        <p className="mt-2 text-sm text-stone-600">
          Events from your tracked calendars will show up here.
        </p>
      </section>
    );
  }

  if (events.length === 0) {
    if (hideEmpty) {
      return null;
    }
    return (
      <section className="mt-10 rounded-xl border border-stone-200 bg-white p-8 text-center">
        <p className="font-semibold">Inbox zero</p>
        <p className="mt-2 text-sm text-stone-600">Every event has a job.</p>
      </section>
    );
  }

  // Split into weeks (Monday first), newest first, since the events come newest first
  const current = getWeek(timeZone);
  const weeks: { weekStart: string; label: string; events: InboxEvent[] }[] = [];
  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  for (const event of events) {
    // "2026-11-24" in the user's time zone
    const week = getWeek(timeZone, dateFormat.format(new Date(event.start_at)));
    if (weeks[weeks.length - 1]?.weekStart !== week.weekStart) {
      weeks.push({
        weekStart: week.weekStart,
        label:
          week.weekStart === current.weekStart
            ? "This week"
            : week.weekStart === current.previousWeekStart
              ? "Last week"
              : formatWeekRange(week, timeZone),
        events: [],
      });
    }
    weeks[weeks.length - 1].events.push(event);
  }

  // A suggestion for each title: the category last picked for it (if it still exists)
  const categoryIds = new Set(categoryGroups.flatMap((group) => group.categories.map((c) => c.id)));
  const titles = [...new Set(events.map((event) => event.title).filter((title): title is string => Boolean(title)))];
  const lastPicked = await latestCategoryByTitle(titles);
  const suggestionFor = (title: string | null) => {
    const categoryId = title ? lastPicked.get(title) : undefined;
    return categoryId && categoryIds.has(categoryId) ? categoryId : null;
  };

  return (
    <div className="mt-10">
      <GroupHeading title="Needs a category" count={events.length} />
      {weeks.map((week) => (
        <InboxWeek
          key={week.weekStart}
          label={week.label}
          count={week.events.length}
          rows={rowsFor(week.events, timeZone, suggestionFor)}
          groups={categoryGroups}
        />
      ))}
    </div>
  );
}

// The most recent category picked for each title, from events that already have one.
// Newest first, so the first one seen per title wins; stops once every title has one.
async function latestCategoryByTitle(titles: string[]) {
  const latest = new Map<string, string>();
  if (titles.length === 0) {
    return latest;
  }

  const supabase = await createClient();
  for (let from = 0; from < MAX_HISTORY; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("events")
      .select("title, category_id")
      .in("title", titles)
      .not("category_id", "is", null)
      .order("start_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error(error.message);
    }
    for (const row of data) {
      if (row.title && row.category_id && !latest.has(row.title)) {
        latest.set(row.title, row.category_id);
      }
    }
    if (data.length < PAGE_SIZE || latest.size === titles.length) {
      break;
    }
  }
  return latest;
}

// One week's events as Inbox rows: grouped by title, biggest groups first. A group lists
// its events too, so one can be sorted differently.
function rowsFor(
  events: InboxEvent[],
  timeZone: string,
  suggestionFor: (title: string | null) => string | null
): InboxRow[] {
  // Oldest first within the week reads more naturally
  const sorted = [...events].sort((a, b) => a.start_at.localeCompare(b.start_at));

  const eventsByTitle = new Map<string, InboxEvent[]>();
  for (const event of sorted) {
    const title = event.title ?? "(No title)";
    eventsByTitle.set(title, [...(eventsByTitle.get(title) ?? []), event]);
  }

  const when = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const hoursOf = (event: InboxEvent) => hoursBetween(event.start_at, event.end_at);

  return [...eventsByTitle.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([title, items]) => {
      const suggested = suggestionFor(items[0].title);
      const hours = items.reduce((sum, item) => sum + hoursOf(item), 0);
      const calendars = [...new Set(items.map((item) => item.calendar?.name).filter(Boolean))].join(", ");
      const isSingle = items.length === 1;
      const summary = isSingle ? when.format(new Date(items[0].start_at)) : `${items.length} events`;

      return {
        key: title,
        title,
        meta: [summary, formatHours(hours), calendars].filter(Boolean).join(" · "),
        eventIds: items.map((item) => item.id),
        suggestedCategoryId: suggested,
        items: isSingle
          ? undefined
          : items.map((item) => ({
              key: item.id,
              title: `${title}, ${when.format(new Date(item.start_at))}`,
              meta: `${when.format(new Date(item.start_at))} · ${formatHours(hoursOf(item))}`,
              eventIds: [item.id],
              suggestedCategoryId: suggested,
            })),
      };
    });
}