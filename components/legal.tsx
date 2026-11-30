// Shared layout for the privacy policy and the terms: a readable column with a title, the date
// it last changed, and sections with headings

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-stone-600">Last updated {updated}</p>
      <div className="mt-8 space-y-10 leading-relaxed text-stone-700">{children}</div>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      <div className="mt-3 space-y-3 [&_a]:font-medium [&_a]:text-accent [&_a:hover]:text-accent-hover [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}
