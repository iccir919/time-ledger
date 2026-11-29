import "server-only";
import { TZDate } from "@date-fns/tz";
import { format, startOfWeek } from "date-fns";
import { createClient } from "@/lib/supabase/server";

// The Monday of the week tracking started, as "2026-11-23", in the user's time zone: the week
// the first tracked calendar was added, the same Monday the sync counts from. Days before it
// aren't tracked, so pages show them as "not tracked" instead of 0h. null when nothing is
// tracked yet.
export async function loadTrackingStart(timeZone: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tracked_calendars")
    .select("created_at")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    return null;
  }
  return format(startOfWeek(new TZDate(Date.parse(data.created_at), timeZone), { weekStartsOn: 1 }), "yyyy-MM-dd");
}
