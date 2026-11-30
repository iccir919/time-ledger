import Link from "next/link";
import { redirect } from "next/navigation";
import PublicPage from "@/components/public-page";
import SignInButton from "@/components/sign-in-button";
import { createClient } from "@/lib/supabase/server";

type HomeProps = {
  searchParams: Promise<{ error?: string; deleted?: string }>;
};

// One bar in the "This week" picture: done (solid), planned (grey) or over a limit (striped),
// with the goal's tick. Widths are percentages of the bar.
function SampleBar({
  name,
  color,
  done,
  extra,
  tick,
  over,
  numbers,
}: {
  name: string;
  color: string;
  done: number;
  extra: number;
  tick: number;
  over?: boolean;
  numbers: string;
}) {
  const extraStyle = over
    ? { background: `repeating-linear-gradient(-45deg, ${color} 0 3px, #fff 3px 6px)` }
    : { background: "#d6d3d1" };
  return (
    <div className="flex items-center gap-3 sm:gap-4">
      <span className="flex w-20 shrink-0 items-center gap-2 text-sm sm:w-24 sm:text-[15px]">
        <span className="size-2.5 rounded-sm" style={{ backgroundColor: color }} />
        {name}
      </span>
      <span className="relative h-2.5 flex-1 rounded-full bg-stone-100">
        <span className="absolute inset-y-0 left-0 rounded-l-full" style={{ width: `${done}%`, backgroundColor: color }} />
        <span className="absolute inset-y-0" style={{ left: `${done}%`, width: `${extra}%`, ...extraStyle }} />
        <span className="absolute -top-1 h-[18px] w-0.5 bg-stone-900" style={{ left: `${tick}%` }} />
      </span>
      <span className="w-20 shrink-0 text-right text-sm tabular-nums sm:w-24">{numbers}</span>
    </div>
  );
}

const STEPS = [
  {
    title: "Connect your calendar",
    text: "Pick the Google calendars that count. Give each a category, and its events sort themselves. The rest you sort in the Inbox.",
  },
  {
    title: "Set goals and limits",
    text: "At least 10 hours of learning, at most 5 of games. Each week gets its own, or copy last week's in one click.",
  },
  {
    title: "Plan, then see where it went",
    text: "Type hours into each day, or put blocks on your calendar. Day, Week and Month show done against plan as it happens.",
  },
];

const PROMISES = [
  {
    title: "Reads the calendars you pick",
    text: "Event times and titles, to count your hours. Only calendars you check, from the week you add them.",
  },
  {
    title: "Edits only its own two",
    text: "If you ask, it creates a Plan and a Log calendar. It can change those and nothing else.",
  },
  {
    title: "Never sold or shared",
    text: "Your data is used only to show you your own time. No ads, no selling, no training AI on it.",
  },
  {
    title: "Yours to delete",
    text: "Delete your account in Settings and everything stored goes with it. You can also remove access in your Google account.",
  },
];

// The home page for visitors who aren't signed in. Signed-in users go straight to the dashboard.
export default async function Home({ searchParams }: HomeProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect("/dashboard");
  }

  const { error, deleted } = await searchParams;

  return (
    <PublicPage>
      {/* Top: the pitch and the product side by side, stacked on phones */}
      <section className="mx-auto flex max-w-5xl flex-wrap items-center gap-12 px-4 pb-16 pt-12 sm:px-6 sm:pt-16 lg:flex-nowrap lg:gap-14">
        <div id="sign-in" className="min-w-0 flex-1 basis-[22rem] scroll-mt-24">
          <p className="text-sm font-semibold uppercase tracking-wider text-accent">Budget your time</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Give every hour a job.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-stone-600">
            Your calendar already knows where your time went. Time Register turns it into a weekly budget: set goals
            and limits by category, plan your days, and see what you did against what you planned.
          </p>

          {deleted && (
            <p className="mt-6 max-w-md rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700">
              Your account and everything stored for it have been deleted.
            </p>
          )}

          {error && (
            <p className="mt-6 max-w-md rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              Sign-in didn&apos;t complete. Please try again.
            </p>
          )}

          <SignInButton className="mt-8" />
          <p className="mt-4 text-sm text-stone-600">Reads your calendars. Only edits the two it creates for you.</p>
        </div>

        {/* A picture of the week, drawn the way the app draws it */}
        <figure className="min-w-0 flex-1 basis-[22rem] rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_12px_32px_rgba(28,25,23,0.06)] sm:p-7">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">This week</span>
            <span className="text-sm text-stone-600">Mon to Sun</span>
          </div>
          <p className="mb-3 mt-5 text-sm text-stone-600">Goals</p>
          <div className="space-y-5">
            <SampleBar name="Coding" color="#6f8fc7" done={66} extra={14} tick={80} numbers="16.5 / 20h" />
            <SampleBar name="Learning" color="#7a5f99" done={48} extra={22} tick={70} numbers="7 / 10h" />
          </div>
          <p className="mb-3 mt-6 text-sm text-stone-600">Limits</p>
          <SampleBar name="Games" color="#a8655f" done={60} extra={12} tick={60} over numbers="6 / 5h max" />
          <figcaption className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-stone-100 pt-4 text-sm text-stone-600">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-[18px] rounded-full bg-stone-500" />
              Done
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-[18px] rounded-full bg-stone-300" />
              Planned
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="h-2 w-[18px] rounded-full"
                style={{ background: "repeating-linear-gradient(-45deg, #78716c 0 3px, #fff 3px 6px)" }}
              />
              Over a limit
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-0.5 bg-stone-900" />
              Goal
            </span>
          </figcaption>
        </figure>
      </section>

      {/* How it works */}
      <section className="border-y border-stone-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="rounded-2xl border border-stone-200 p-6">
                <span className="flex size-8 items-center justify-center rounded-full bg-accent-soft font-semibold text-accent">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 leading-relaxed text-stone-600">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* What it does with your Google account, in plain words */}
      <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">What it does with your Google account</h2>
        <div className="mt-8 grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
          {PROMISES.map((promise) => (
            <div key={promise.title}>
              <h3 className="font-semibold">{promise.title}</h3>
              <p className="mt-1.5 leading-relaxed text-stone-600">{promise.text}</p>
            </div>
          ))}
        </div>
        <p className="mt-8">
          <Link href="/privacy" className="font-medium text-accent hover:text-accent-hover">
            Read the privacy policy
          </Link>
        </p>
      </section>

      {/* One more way in */}
      <section className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-accent-soft p-8 sm:p-10">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">See where this week is going.</h2>
            <p className="mt-2 text-stone-700">Setup takes about five minutes.</p>
          </div>
          <SignInButton />
        </div>
      </section>
    </PublicPage>
  );
}
