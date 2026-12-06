// How much of a passed Plan block is already covered by done time you logged in the same
// category. The covered part needs no answer; only the rest ("open") is still a question.

export type Span = { startMs: number; endMs: number };

// Open slivers shorter than this don't count, so a plan logged a minute short still settles
const SLACK_MS = 60_000;

// The logged spans clipped to the block and merged, and the gaps between them ("open")
export function coverage(block: Span, logged: Span[]): { logged: Span[]; open: Span[] } {
  const clipped = logged
    .map((span) => ({ startMs: Math.max(span.startMs, block.startMs), endMs: Math.min(span.endMs, block.endMs) }))
    .filter((span) => span.endMs > span.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const merged: Span[] = [];
  for (const span of clipped) {
    const last = merged[merged.length - 1];
    if (last && span.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, span.endMs);
    } else {
      merged.push({ ...span });
    }
  }

  const open: Span[] = [];
  let cursor = block.startMs;
  for (const span of merged) {
    if (span.startMs - cursor >= SLACK_MS) {
      open.push({ startMs: cursor, endMs: span.startMs });
    }
    cursor = Math.max(cursor, span.endMs);
  }
  if (block.endMs - cursor >= SLACK_MS) {
    open.push({ startMs: cursor, endMs: block.endMs });
  }

  return { logged: merged, open };
}

// Hours in these spans, counting only the part between from and to when given
export function spanHours(spans: Span[], from = -Infinity, to = Infinity) {
  return spans.reduce((sum, span) => {
    const start = Math.max(span.startMs, from);
    const end = Math.min(span.endMs, to);
    return end > start ? sum + (end - start) / 3_600_000 : sum;
  }, 0);
}
