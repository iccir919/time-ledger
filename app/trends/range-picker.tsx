import Switch from "@/components/switch";
import type { RangeKey, TrendRange } from "@/lib/trends";

// The range choices, as links (?range=4w). Only ranges with enough history are offered.
// With just one (a new user's "All time · 3 days"), it's plain text, not a button that does nothing.
export default function RangePicker({
  ranges,
  current,
  basePath,
}: {
  ranges: TrendRange[];
  current: RangeKey;
  basePath: string;
}) {
  if (ranges.length === 1) {
    return <span className="text-sm text-stone-500">{ranges[0].label}</span>;
  }
  return (
    <Switch
      label="Time range"
      options={ranges.map((range) => ({ key: range.key, label: range.label, href: `${basePath}?range=${range.key}` }))}
      value={current}
    />
  );
}
