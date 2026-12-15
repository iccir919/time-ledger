// The cookie that remembers the last range chosen on Trends (its query: "range=7d", or
// "range=custom&from=...&to=..."), so the page opens on it next time. Its own file, with no
// server code in it, so the range picker in the browser can use it too.
export const RANGE_COOKIE = "trends_range";

// The range a remembered query asks for
export function rangeFromCookie(value: string | undefined) {
  const params = new URLSearchParams(value ?? "");
  return {
    range: params.get("range") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  };
}
