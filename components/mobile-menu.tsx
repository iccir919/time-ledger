"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import SignOutButton from "@/components/sign-out-button";

type MobileMenuProps = {
  pages: { href: string; label: string }[];
  email: string | undefined;
};

// Phones: a menu button at the left of the header that slides a sidebar in from the left,
// with every page (the one you're on highlighted), your email, Settings, Sign out and the legal links
export default function MobileMenu({ pages, email }: MobileMenuProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Close when the page changes (a link was tapped)
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }

  // While open: Escape closes it, and the page behind doesn't scroll
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen(true)}
        className="-ml-2 flex size-9 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100"
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-5" aria-hidden="true">
          <path d="M3.5 6h13M3.5 10h13M3.5 14h13" strokeLinecap="round" />
        </svg>
      </button>

      {/* The dim page behind; tapping it closes the menu */}
      <div
        aria-hidden="true"
        onClick={() => setOpen(false)}
        className={`fixed inset-0 z-40 bg-stone-900/30 transition-opacity duration-200 ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      {/* The sidebar. Always there so it can slide; inert while closed so it can't be tabbed to */}
      <aside
        id="mobile-menu"
        aria-label="Menu"
        inert={!open}
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl transition-transform duration-200 ease-out ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
          <span className="font-semibold tracking-tight">Time Register</span>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            className="-mr-2 flex size-9 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-5" aria-hidden="true">
              <path d="M5 5l10 10M15 5 5 15" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          {pages.map((page) => {
            const current = isCurrent(page.href);
            return (
              <Link
                key={page.href}
                href={page.href}
                aria-current={current ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`rounded-lg px-4 py-3 text-lg ${
                  current
                    ? "bg-accent-soft font-semibold text-accent"
                    : "text-stone-700 hover:bg-stone-100"
                }`}
              >
                {page.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-stone-100 px-4 py-4">
          <p className="truncate text-sm text-stone-500">{email}</p>
          <div className="-ml-3 mt-2 flex flex-wrap items-center gap-1">
            <Link
              href="/settings"
              aria-current={isCurrent("/settings") ? "page" : undefined}
              onClick={() => setOpen(false)}
              className={`rounded-lg px-3 py-1.5 text-sm ${
                isCurrent("/settings") ? "bg-accent-soft font-semibold text-accent" : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Settings
            </Link>
            <SignOutButton />
          </div>
          <p className="mt-3 flex gap-4 text-xs text-stone-500">
            <Link href="/privacy" onClick={() => setOpen(false)} className="hover:text-stone-800">
              Privacy
            </Link>
            <Link href="/terms" onClick={() => setOpen(false)} className="hover:text-stone-800">
              Terms
            </Link>
          </p>
        </div>
      </aside>
    </div>
  );
}
