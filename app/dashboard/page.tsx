import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppHeader from "@/components/app-header";
import ReconnectGoogle from "@/components/reconnect-google";
import { loadCalendarContext, type SyncResult } from "@/lib/sync-events";
import { getWeek } from "@/lib/week";
import Overview from "./overview";
import SetupCard, { loadSetupSteps } from "./setup-card";

// The dashboard is about right now, so it always shows this week
export default async function Dashboard() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const fullName = user.user_metadata.full_name as string | undefined;
  const firstName = fullName?.split(" ")[0] ?? user.email;

  // The "Get set up" card for new users (null once done or hidden)
  const setup = await loadSetupSteps();

  // Pull recent events from Google. If it fails, still show the page.
  let sync: SyncResult | null = null;
  try {
    sync = await loadCalendarContext(user.id);
  } catch (error) {
    console.error("Sync failed:", error);
  }

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />

      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>

        {setup && <SetupCard steps={setup.steps} needsCalendars={setup.needsCalendars} />}

        {sync === null && (
          <p className="mt-10 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Couldn&apos;t sync with Google Calendar right now. Try refreshing the page.
          </p>
        )}

        {sync?.status === "reconnect" && <ReconnectGoogle />}

        {sync?.status === "ok" && (
          <Overview
            userId={user.id}
            timeZone={sync.timeZone}
            week={getWeek(sync.timeZone)}
            setupShowing={setup !== null}
          />
        )}
      </main>
    </div>
  );
}