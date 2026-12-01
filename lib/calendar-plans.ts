import "server-only";
import { loadPlanBlocks, nameKey } from "@/lib/plan-blocks";
import { hoursByDay } from "@/lib/plan-math";
import { createClient } from "@/lib/supabase/server";

// Hours on the Plan calendar per category per day ("<categoryId>:<date>"), for a week or a
// month's weeks. A block counts for the category whose name matches its title; blocks that
// match none are left out. Empty when there's no Plan calendar, or Google can't be reached.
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

  const { blocks } = await loadPlanBlocks(userId, planCalendarId, range);
  const idByName = new Map(
    (groups ?? []).flatMap((group) => group.categories.map((category) => [nameKey(category.name), category.id] as const))
  );

  return hoursByDay(
    blocks.map((block) => ({
      categoryId: idByName.get(nameKey(block.title)) ?? null,
      startAt: block.startAt,
      endAt: block.endAt,
    })),
    range.days
  ).total;
}
