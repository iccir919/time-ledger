import Link from "next/link";
import MobileMenu from "@/components/mobile-menu";
import SignOutButton from "@/components/sign-out-button";
import SyncStatus from "@/components/sync-status";
import { loadToConfirm } from "@/lib/plan-confirm";
import { createClient } from "@/lib/supabase/server";

type AppHeaderProps = {
  email: string | undefined;
};

// The signed-in pages, in the header and the loading screen
export const PAGES = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/budget", label: "Plan" },
  { href: "/trends", label: "Trends" },
  { href: "/categories", label: "Categories" },
  { href: "/calendars", label: "Calendars" },
];

// The inbox tray icon
function InboxIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="size-4" aria-hidden="true">
      <path d="M3 11.5V15a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 17 15v-3.5" />
      <path d="M3 11.5 5 4.5h10l2 7h-4a3 3 0 0 1-6 0H3Z" strokeLinejoin="round" />
    </svg>
  );
}

// The bar on every page. Wide screens show every page by name, then the Inbox, the sync icon,
// Settings (shown as your email on the widest screens) and Sign out. Phones show a menu button and the logo on the left, the Inbox and the sync icon
// on the right; the menu slides in from the left with the pages, your email and Sign out.
export default async function AppHeader({ email }: AppHeaderProps) {
  // How many events still need a category, for the Inbox button
  const supabase = await createClient();
  const { count } = await supabase
    .from("events")
    .select("id, tracked_calendars!inner(hidden)", { count: "exact", head: true })
    .eq("tracked_calendars.hidden", false)
    .is("category_id", null);
  // Plus Plan blocks waiting for Done or Didn't happen
  const toSort = (count ?? 0) + (await loadToConfirm()).length;

  const badge =
    toSort > 0 ? (
      <span className="min-w-5 rounded-full bg-stone-600 px-1.5 text-center text-xs leading-5 text-white">
        {toSort > 99 ? "99+" : toSort}
      </span>
    ) : null;

  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6 md:py-4 xl:max-w-7xl 2xl:max-w-[88rem]">
        <div className="flex items-center gap-2 md:gap-6">
          <MobileMenu pages={PAGES} email={email} />
          <Link href="/dashboard" className="whitespace-nowrap font-semibold tracking-tight">
            Time Register
          </Link>

          {/* Wide screens: every page by name */}
          <nav className="hidden items-center gap-4 text-sm text-stone-600 md:flex">
            {PAGES.map((page) => (
              <Link key={page.href} href={page.href} className="whitespace-nowrap hover:text-stone-900">
                {page.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* The Inbox and the sync icon (once, at every width), then Sign out on wide screens */}
        <div className="flex items-center gap-1 whitespace-nowrap md:gap-3">
          <Link
            href="/inbox"
            aria-label={toSort > 0 ? `Inbox, ${toSort} to sort` : "Inbox"}
            className="flex h-9 items-center gap-1.5 rounded-full bg-stone-100 px-3 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-200 md:h-auto md:py-1 md:pl-2.5 md:pr-1.5"
          >
            <InboxIcon />
            <span className="hidden md:inline">Inbox</span>
            {badge ?? <span className="hidden pr-1 md:inline" />}
          </Link>
          <SyncStatus />

          {/* Wide screens: Settings (your email on the widest) and Sign out */}
          <Link
            href="/settings"
            title="Settings"
            className="ml-2 hidden rounded-lg px-2 py-1.5 text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900 md:inline"
          >
            <span className="xl:hidden">Settings</span>
            <span className="hidden xl:inline">{email}</span>
          </Link>
          <div className="hidden md:block">
            <SignOutButton />
          </div>

        </div>
      </div>
    </header>
  );
}
