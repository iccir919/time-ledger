import Link from "next/link";
import { redirect } from "next/navigation";
import AppHeader from "@/components/app-header";
import SignOutButton from "@/components/sign-out-button";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CONTACT_EMAIL } from "@/lib/site";
import DeleteAccount from "./delete-account";

type SettingsPageProps = {
  searchParams: Promise<{ error?: string }>;
};

// Things you set once or rarely touch: your account, the Google connection, the legal pages,
// and deleting your account
export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }

  const { error } = await searchParams;
  // Tokens are server-only (users can't read that table), so check with the admin client
  const { data: tokens } = await createAdminClient()
    .from("google_tokens")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  const connected = Boolean(tokens);

  const section = "rounded-xl border border-stone-200 bg-white p-6";

  return (
    <div className="min-h-screen">
      <AppHeader email={user.email} />
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

        {error && (
          <p className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error === "confirm"
              ? "Type delete to confirm, then try again."
              : "Your account couldn't be deleted. Please try again, or email us."}
          </p>
        )}

        <section className={`mt-8 ${section}`}>
          <h2 className="font-semibold">Account</h2>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-stone-600">Signed in as</p>
              <p className="truncate font-medium">{user.email}</p>
            </div>
            <SignOutButton />
          </div>
        </section>

        <section className={`mt-6 ${section}`}>
          <h2 className="font-semibold">Google Calendar</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            {connected
              ? "Connected. Time Register reads the calendars you pick, and edits only its own Plan and Log calendars."
              : "Not connected. Sign in with Google again to reconnect."}
          </p>
          <p className="mt-3 text-sm">
            <Link href="/calendars" className="font-medium text-accent hover:text-accent-hover">
              Choose calendars
            </Link>
            <span className="text-stone-300"> · </span>
            <a
              href="https://myaccount.google.com/connections"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-accent hover:text-accent-hover"
            >
              Manage access in your Google account
            </a>
          </p>
        </section>

        <section className={`mt-6 ${section}`}>
          <h2 className="font-semibold">Privacy and terms</h2>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <Link href="/privacy" className="font-medium text-accent hover:text-accent-hover">
              Privacy policy
            </Link>
            <Link href="/terms" className="font-medium text-accent hover:text-accent-hover">
              Terms of use
            </Link>
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-accent hover:text-accent-hover">
              Contact
            </a>
          </p>
        </section>

        <section className="mt-6 rounded-xl border border-red-200 bg-white p-6">
          <h2 className="font-semibold text-red-800">Delete account</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            Permanently delete your account and everything Time Register has stored for you.
          </p>
          <div className="mt-4">
            <DeleteAccount />
          </div>
        </section>
      </main>
    </div>
  );
}
