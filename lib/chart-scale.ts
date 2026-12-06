// Shared by Trends' charts: a tidy axis, and which bars get a label

// At most this many labels under the bars (more would crowd)
const MAX_LABELS = 6;

// A round top for the axis, with 3 to 5 steps of a tidy size (1, 2, 2.5 or 5 times a power of 10)
export function niceScale(max: number) {
  if (max <= 0) {
    return { top: 1, step: 1 };
  }
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough)!;
  return { top: Math.ceil(max / step) * step, step };
}

// Which bars get a label: evenly spread, at most MAX_LABELS, always including the one to keep
export function pickLabels(count: number, keep = -1, max = MAX_LABELS) {
  if (count <= max) {
    return new Set(Array.from({ length: count }, (_, index) => index));
  }
  const picks = Array.from({ length: max }, (_, index) => Math.round((index * (count - 1)) / (max - 1)));
  if (keep !== -1 && !picks.includes(keep)) {
    const nearest = picks.reduce((best, index) => (Math.abs(index - keep) < Math.abs(best - keep) ? index : best));
    picks[picks.indexOf(nearest)] = keep;
  }
  return new Set(picks);
}
