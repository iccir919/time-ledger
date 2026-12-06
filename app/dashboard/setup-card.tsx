import Link from "next/link";
import { createBothCalendars } from "@/app/calendars/actions";
import { buttonClasses } from "@/components/button";
import OptionalTag from "@/components/optional-tag";
import { looksLikeLogCalendar } from "@/lib/log-calendar";
import { createClient } from "@/lib/supabase/server";
import { getWeek } from "@/lib/week";
import { hideSetup } from "./actions";

type Step = {
  title: string;
  note: string;
  href: string;
  action: string;
  done: boolean;
};

// A check mark for finished steps
function CheckIcon() {
  return (
    <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5" aria-hidden="true">
      <path d="M3 7.5 6 10l5-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// "Get set up": the first steps for a new user, at the top of the dashboard. Each step ticks
// itself by looking at the user's data, the next one is highlighted, and the card goes away
// once every step is done or the user hides it.
// Returns null when there's nothing to show, so the page can tell whether it's showing.
export async function loadSetupSteps() {
  const supabase = await createClient();

  const { data: settings } = await supabase
    .from("user_settings")
    .select("setup_hidden, time_zone, plan_calendar_id, log_calendar_id")
    .maybeSingle();
  if (settings?.setup_hidden) {
    return null;
  }

  const week = getWeek(settings?.time_zone ?? "UTC");
  const [categoriesResult, calendarsResult, goalsResult] = await Promise.all([
    supabase.from("categories").select("id", { count: "exact", head: true }),
    supabase.from("tracked_calendars").select("name, default_category_id").eq("hidden", false),
    supabase.from("weekly_budgets").select("id", { count: "exact", head: true }).eq("week_start", week.weekStart),
  ]);

  // The Log calendar is tracked behind the scenes and its events carry their own
  // category, so it doesn't count as one of "your" calendars here
  const calendars = (calendarsResult.data ?? []).filter((calendar) => !looksLikeLogCalendar(calendar.name));
  const steps: Step[] = [
    {
      title: "Make your categories",
      note: "What you spend time on, like Work, Exercise or Learning. You can start from a ready-made set.",
      href: "/categories",
      action: "Make categories",
      done: (categoriesResult.count ?? 0) > 0,
    },
    {
      title: "Pick the calendars that count",
      note: "Their events become your done time. Nothing shows up until you pick at least one.",
      href: "/calendars",
      action: "Pick calendars",
      done: calendars.length > 0,
    },
    {
      title: "Give each calendar a category",
      note: "So its events sort themselves. Anything left over waits in the Inbox.",
      href: "/calendars",
      action: "Set defaults",
      done: calendars.length > 0 && calendars.every((calendar) => calendar.default_category_id),
    },
    {
      title: "Set this week's goals",
      note: "A minimum for what you want more of, a limit for what you want less of. Fine to wait a few days and see where your time goes first.",
      href: "/budget?view=week",
      action: "Set goals",
      done: (goalsResult.count ?? 0) > 0,
    },
  ];

  if (steps.every((step) => step.done)) {
    return null;
  }
  // The optional extra at the bottom, until both calendars exist
  const needsCalendars = !settings?.plan_calendar_id || !settings?.log_calendar_id;
  return { steps, needsCalendars };
}

type SetupCardProps = {
  steps: Step[];
  needsCalendars: boolean;
};

export default function SetupCard({ steps, needsCalendars }: SetupCardProps) {
  const doneCount = steps.filter((step) => step.done).length;
  const nextIndex = steps.findIndex((step) => !step.done);

  return (
    <section className="mt-8 rounded-xl border border-stone-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-semibold">Get set up</h2>
        <span className="text-sm text-stone-600">
          {doneCount} of {steps.length} done
        </span>
      </div>
      <div
        className="mt-3 h-1.5 rounded-full bg-stone-100"
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
      >
        <div className="h-1.5 rounded-full bg-accent" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>

      <ol className="mt-4 space-y-1">
        {steps.map((step, index) => {
          const isNext = index === nextIndex;

          if (step.done) {
            return (
              <li key={step.title} className="flex items-center gap-3.5 rounded-lg px-3 py-2.5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-white">
                  <CheckIcon />
                </span>
                <span className="min-w-0 flex-1 text-sm text-stone-500 line-through">{step.title}</span>
                <span className="text-xs text-stone-500">Done</span>
              </li>
            );
          }

          return (
            <li
              key={step.title}
              className={`flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-lg px-3 ${
                isNext ? "bg-accent-soft py-4" : "py-2.5"
              }`}
            >
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-xs ${
                  isNext ? "border-accent font-semibold text-accent" : "border-stone-300 text-stone-500"
                }`}
              >
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 basis-60">
                <span className={`block text-sm ${isNext ? "font-semibold" : ""}`}>{step.title}</span>
                <span className={`mt-0.5 block text-sm ${isNext ? "text-stone-700" : "text-stone-500"}`}>{step.note}</span>
              </span>
              {isNext ? (
                <Link
                  href={step.href}
                  className="flex h-10 shrink-0 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  {step.action}
                </Link>
              ) : (
                <Link href={step.href} className="shrink-0 px-1 py-2 text-sm font-medium text-accent hover:text-accent-hover">
                  {step.action}
                </Link>
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-4 border-t border-stone-100 pt-4">
        {/* Not a numbered step: skipping it never leaves setup unfinished */}
        {needsCalendars && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-stone-200 p-3">
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-sm font-medium">
                Plan and Log calendars <OptionalTag />
              </p>
              <p className="mt-1 text-sm text-stone-600">
                Two calendars in your Google account, so you can block out time ahead and log what you
                did from here. Skip them to just track the calendars you already use.
              </p>
            </div>
            <form action={createBothCalendars} className="shrink-0">
              <input type="hidden" name="return_to" value="/dashboard" />
              <button className={buttonClasses("primary")}>Create both</button>
            </form>
          </div>
        )}
        <form action={hideSetup} className={`flex justify-end ${needsCalendars ? "mt-2" : ""}`}>
          <button type="submit" className="rounded-lg px-2 py-2 text-sm text-stone-500 hover:bg-stone-100 hover:text-stone-800">
            Hide setup
          </button>
        </form>
      </div>
    </section>
  );
}