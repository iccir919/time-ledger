// Clock time: how many real hours a set of events covers, with any hour that more than one
// event covers counted once. Totals use this ("Done this week", a day's total), while each
// category keeps full credit for its own events.

export type Interval = { startMs: number; endMs: number };

// Hours covered between `from` and `to` (milliseconds), overlaps counted once
export function clockHours(intervals: Interval[], from: number, to: number) {
  const clipped = intervals
    .map(({ startMs, endMs }) => [Math.max(startMs, from), Math.min(endMs, to)] as const)
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);

  let totalMs = 0;
  let runStart = 0;
  let runEnd = 0;
  for (const [start, end] of clipped) {
    if (start > runEnd) {
      // A gap: close the run so far and start a new one
      totalMs += runEnd - runStart;
      runStart = start;
      runEnd = end;
    } else if (end > runEnd) {
      runEnd = end;
    }
  }
  totalMs += runEnd - runStart;
  return totalMs / 3_600_000;
}

// Hours between `from` and `to` when two or more events were going on at once. Three events
// from 2 to 5 PM are 3 hours of overlap, the same as two would be.
export function overlapHours(intervals: Interval[], from: number, to: number) {
  // Every start adds one event going on, every end takes one away
  const changes = intervals
    .map(({ startMs, endMs }) => [Math.max(startMs, from), Math.min(endMs, to)] as const)
    .filter(([start, end]) => end > start)
    .flatMap(([start, end]) => [
      [start, 1],
      [end, -1],
    ])
    // At the same moment, ends before starts, so back-to-back events don't count as overlapping
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  let totalMs = 0;
  let goingOn = 0;
  let previous = 0;
  for (const [time, change] of changes) {
    if (goingOn >= 2) {
      totalMs += time - previous;
    }
    goingOn += change;
    previous = time;
  }
  return totalMs / 3_600_000;
}

// "3h overlapped": the note beside a total (null when nothing overlapped, or under a minute)
export function overlapNote(overlapped: number, formatHours: (hours: number) => string) {
  return overlapped >= 1 / 60 ? `${formatHours(overlapped)} overlapped` : null;
}

// What the note means, for its tooltip or tap
export const OVERLAP_EXPLAINED = "Events at the same time count once here. Each category still gets its full time.";

// A span of time in one category (or none)
export type CategorySpan = { categoryId: string | null; startMs: number; endMs: number };

// Events in the same category that overlap, merged into one span, so an hour when two events of
// one category ran at once counts once for that category (two Work events from 2 to 3 PM are
// 1h of Work, not 2h). Different categories are never merged: each keeps full credit for its
// own time. Events without a category are left as they are.
export function mergeSameCategory(spans: CategorySpan[]): CategorySpan[] {
  const merged: CategorySpan[] = [];
  const byCategory = new Map<string, CategorySpan[]>();
  for (const span of spans) {
    if (span.endMs <= span.startMs) {
      continue;
    }
    if (!span.categoryId) {
      merged.push(span);
      continue;
    }
    const list = byCategory.get(span.categoryId) ?? [];
    list.push(span);
    byCategory.set(span.categoryId, list);
  }
  for (const list of byCategory.values()) {
    list.sort((a, b) => a.startMs - b.startMs);
    let current = { ...list[0] };
    for (const span of list.slice(1)) {
      if (span.startMs < current.endMs) {
        current.endMs = Math.max(current.endMs, span.endMs);
      } else {
        merged.push(current);
        current = { ...span };
      }
    }
    merged.push(current);
  }
  return merged;
}
