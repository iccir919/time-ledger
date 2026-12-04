import "server-only";
import { loadPlanBlocks, nameKey } from "@/lib/plan-blocks";
import { countedEnd, loadConfirmedLengths } from "@/lib/plan-confirm";
import { hoursByDay } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";

// Hours on the Plan calendar per category per day ("<categoryId>:<date>"), for a week or a
// month's weeks. A block counts for the category whose name matches its title; blocks that
// match none are left out. A block confirmed as Done at another time counts only for what was
// done. Empty when there's no Plan calendar, or Google can't be reached.
// Together with the hours typed, this gives each day's plan (see mergePlans).
export async function loadCalendarPlans(range: {
  start: Date;
  end: Date;
  days: { date: string; start: Date; end: Date }[];
}): Promise<Record<string, number>> {
  const supabase = await createClient();
  const [{ data: userData }, { data: settings }, { data: groups }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("user_settings").select("plan_calendar_id").maybeSingle(),
    supabase.from("category_groups").select("categories(id, name)"),
  ]);
  const userId = userData.user?.id;
  const planCalendarId = settings?.plan_calendar_id;
  if (!userId || !planCalendarId) {
    return {};
  }

  const [{ blocks }, lengths] = await Promise.all([
    loadPlanBlocks(userId, planCalendarId, range),
    // Blocks confirmed at another time count only for what was done
    loadConfirmedLengths(),
  ]);
  const idByName = new Map(
    (groups ?? []).flatMap((group) => group.categories.map((category) => [nameKey(category.name), category.id] as const))
  );

  return hoursByDay(
    blocks.map((block) => ({
      categoryId: idByName.get(nameKey(block.title)) ?? null,
      startAt: block.startAt,
      endAt: new Date(countedEnd(block.id, Date.parse(block.startAt), Date.parse(block.endAt), lengths)).toISOString(),
    })),
    range.days
  ).total;
}
