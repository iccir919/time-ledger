import Link from "next/link";
import SignInButton from "@/components/sign-in-button";
import { APP_NAME, CONTACT_EMAIL } from "@/lib/site";

// The frame for pages anyone can see without signing in (the home page, privacy and terms):
// a plain header with the name and a Sign in that goes straight to Google, the page, and a footer with the legal links.
export default function PublicPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="font-semibold tracking-tight">
            {APP_NAME}
          </Link>
          <SignInButton compact />
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="border-t border-stone-200">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-stone-600 sm:px-6">
          <span>
            © {new Date().getFullYear()} {APP_NAME}
          </span>
          <nav className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="hover:text-stone-900">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-stone-900">
              Terms
            </Link>
            <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-stone-900">
              Contact
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
