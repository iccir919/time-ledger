import Link from "next/link";
import { PAGES } from "@/components/app-header";

// A grey placeholder shape, gently pulsing
function Bone({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-stone-200/70 ${className}`} />;
}

// The loading screen for signed-in pages: the header straight away, then grey shapes where the
// page's cards will be, until the page arrives. Signed-out visitors never see it: the proxy
// sends them to the home page first.
export default function PageSkeleton() {
  return (
    <>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6 md:py-4 xl:max-w-7xl 2xl:max-w-[88rem]">
          <div className="flex items-center gap-2 md:gap-6">
            <Bone className="size-9 rounded-full md:hidden" />
            <Link href="/dashboard" className="whitespace-nowrap font-semibold tracking-tight">
              Time Register
            </Link>
            <nav className="hidden items-center gap-4 text-sm text-stone-600 md:flex">
              {PAGES.map((page) => (
                <Link key={page.href} href={page.href} className="whitespace-nowrap hover:text-stone-900">
                  {page.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <Bone className="h-8 w-20 rounded-full" />
            <Bone className="size-6 rounded-full" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12" aria-busy="true" aria-label="Loading">
        <Bone className="h-7 w-56" />
        <Bone className="mt-3 h-4 w-32" />
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <Bone className="h-4 w-20" />
            <Bone className="mt-4 h-7 w-full" />
            <Bone className="mt-6 h-3 w-4/5" />
            <Bone className="mt-3 h-3 w-2/3" />
            <Bone className="mt-3 h-3 w-3/4" />
            <Bone className="mt-6 h-10 w-full rounded-lg" />
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-5">
            <Bone className="h-4 w-24" />
            <Bone className="mt-6 h-3 w-3/5" />
            <Bone className="mt-2.5 h-2 w-full" />
            <Bone className="mt-6 h-3 w-1/2" />
            <Bone className="mt-2.5 h-2 w-full" />
            <Bone className="mt-6 h-3 w-2/3" />
            <Bone className="mt-2.5 h-2 w-full" />
          </div>
        </div>
      </main>
    </>
  );
}
