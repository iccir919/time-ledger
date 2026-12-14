import { formatHours } from "@/lib/hours";
import type { GoalRow, GoalTile } from "@/lib/trend-goals";
import type { TrendWeek } from "@/lib/trends";

// Weeks shown: the latest 8 on a computer, the latest 4 on a phone, so nothing scrolls sideways
const MAX_WEEKS = 8;
const PHONE_WEEKS = 4;

// "Week goals": a table with one row per category that had a goal or limit, one column per
// week (latest last), and a Met column. Each cell is "done / goal": green with a ✓ when met
// (or within the limit), "Xh over" under a limit that was passed. This week is still going,
// so it's gray and isn't counted in Met.
export default function WeekGoalsCard({ rows, weeks }: { rows: GoalRow[]; weeks: TrendWeek[] }) {
  const start = Math.max(0, weeks.length - MAX_WEEKS);
  const shown = weeks.slice(start).map((week, offset) => ({ week, index: start + offset }));
  // Columns before the latest 4 hide on a phone
  const phoneHidden = (position: number) => (position < shown.length - PHONE_WEEKS ? "hidden sm:table-cell" : "");

  return (
    <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">Week goals</h2>
      <p className="mt-0.5 text-sm text-stone-500">Each week&apos;s hours against that week&apos;s goal or limit</p>

      <table className="mt-4 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-xs text-stone-500">
            <th className="py-1.5 pr-2 text-left font-normal">
              <span className="sr-only">Category</span>
            </th>
            {shown.map(({ week }, position) => (
              <th
                key={week.weekStart}
                className={`px-2 py-1.5 text-right font-normal whitespace-nowrap ${phoneHidden(position)} ${
                  week.isCurrent ? "font-medium text-stone-700" : ""
                }`}
              >
                {week.label}
              </th>
            ))}
            <th className="py-1.5 pl-2 text-right font-normal">Met</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isLimit = row.latest.direction === "at_most";
            return (
              <tr key={row.id} className="border-t border-stone-100 align-top">
                <td className="py-2.5 pr-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  {isLimit && <span className="ml-[1.125rem] text-xs text-stone-500">limit</span>}
                </td>
                {shown.map(({ week, index }, position) => (
                  <td key={week.weekStart} className={`px-2 py-2.5 text-right whitespace-nowrap ${phoneHidden(position)}`}>
                    <Cell tile={row.tiles[index]} current={week.isCurrent} />
                  </td>
                ))}
                <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                  {row.finished > 0 ? `${row.met} of ${row.finished}` : <span className="text-stone-400">–</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-stone-500">This week is still going, so it isn&apos;t counted in Met.</p>
    </section>
  );
}

// One week: "28.25 / 30h", green with a ✓ when met; under a passed limit, "Xh over"
function Cell({ tile, current }: { tile: GoalTile; current: boolean }) {
  if (!tile) {
    return <span className="text-xs text-stone-400">no goal</span>;
  }
  const over = tile.direction === "at_most" ? tile.done - tile.goal : 0;
  const text = `${formatHours(tile.done).replace(/h$/, "")} / ${formatHours(tile.goal)}`;
  if (current) {
    return <span className="text-stone-500">{text}</span>;
  }
  if (tile.met) {
    return <span className="font-medium text-accent">{text} ✓</span>;
  }
  return (
    <>
      <span>{text}</span>
      {over > 0.005 && <span className="block text-xs text-stone-500">{formatHours(over)} over</span>}
    </>
  );
}
