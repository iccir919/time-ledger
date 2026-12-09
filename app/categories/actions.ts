"use server";

import { revalidatePath } from "next/cache";
import { directionOfKind, kindOf } from "@/lib/goals";
import { createClient } from "@/lib/supabase/server";
import { starterCategories } from "@/lib/starter-categories";
import { getWeek } from "@/lib/week";

// Read a name from a form, trimmed and capped at 50 characters
function readName(formData: FormData) {
  return String(formData.get("name") ?? "").trim().slice(0, 50);
}

export async function addStarterCategories() {
  const supabase = await createClient();

  // Only add the starter set if the user has no groups yet
  const { count } = await supabase
    .from("category_groups")
    .select("id", { count: "exact", head: true });

  if (count && count > 0) {
    return;
  }

  for (const [groupIndex, starter] of starterCategories.entries()) {
    const { data: group, error } = await supabase
      .from("category_groups")
      .insert({ name: starter.group, sort_order: groupIndex })
      .select("id")
      .single();

    if (error) {
      throw new Error(error.message);
    }

    const { error: categoriesError } = await supabase.from("categories").insert(
      starter.categories.map((category, index) => ({
        group_id: group.id,
        name: category.name,
        color: category.color,
        sort_order: index,
      }))
    );

    if (categoriesError) {
      throw new Error(categoriesError.message);
    }
  }

  revalidatePath("/categories");
}

export async function addGroup(formData: FormData) {
  const name = readName(formData);
  if (!name) {
    return;
  }

  const supabase = await createClient();

  // New groups go at the end
  const { count } = await supabase
    .from("category_groups")
    .select("id", { count: "exact", head: true });

  const { error } = await supabase
    .from("category_groups")
    .insert({ name, sort_order: count ?? 0 });

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}

export async function addCategory(formData: FormData) {
  const name = readName(formData);
  const groupId = String(formData.get("group_id") ?? "");
  const rawColor = String(formData.get("color") ?? "");
  const color = /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : "#2f6f68";

  if (!name || !groupId) {
    return;
  }

  const supabase = await createClient();

  // New categories go at the end of their group
  const { count } = await supabase
    .from("categories")
    .select("id", { count: "exact", head: true })
    .eq("group_id", groupId);

  const { error } = await supabase
    .from("categories")
    .insert({ name, group_id: groupId, color, kind: kindOf(String(formData.get("kind") ?? "")), sort_order: count ?? 0 });

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}

export async function renameGroup(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const name = readName(formData);

  if (!id || !name) {
    return;
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("category_groups")
    .update({ name })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}

export async function renameCategory(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const name = readName(formData);

  if (!id || !name) {
    return;
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("categories")
    .update({ name })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}

export async function deleteGroup(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) {
    return;
  }

  const supabase = await createClient();

  // Safety check: only delete empty groups, so categories are never lost by accident
  const { count } = await supabase
    .from("categories")
    .select("id", { count: "exact", head: true })
    .eq("group_id", id);

  if (count && count > 0) {
    return;
  }

  const { error } = await supabase.from("category_groups").delete().eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}

export async function deleteCategory(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) {
    return;
  }

  const supabase = await createClient();
  const { error } = await supabase.from("categories").delete().eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}

export async function updateCategoryColor(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const color = String(formData.get("color") ?? "");

  // Only accept a hex color like #2f6f68
  if (!id || !/^#[0-9a-f]{6}$/i.test(color)) {
    return;
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("categories")
    .update({ color })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/categories");
}
// Change what a category is for (Goal, Limit or Track only). From this week on, its week goals
// follow: Track only removes them, and Goal or Limit turns them that way. Past weeks keep what
// they were, so their history doesn't change.
export async function setCategoryKind(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const kind = kindOf(String(formData.get("kind") ?? ""));
  if (!id) {
    return;
  }

  const supabase = await createClient();
  const [{ error }, { data: settings }] = await Promise.all([
    supabase.from("categories").update({ kind }).eq("id", id),
    supabase.from("user_settings").select("time_zone").maybeSingle(),
  ]);
  if (error) {
    throw new Error(error.message);
  }

  const weekStart = getWeek(settings?.time_zone ?? "UTC").weekStart;
  // Track only has no week goals; a 0h goal means nothing, so those go too
  if (kind !== "limit") {
    let removal = supabase.from("weekly_budgets").delete().eq("category_id", id).gte("week_start", weekStart);
    if (kind === "goal") {
      removal = removal.eq("goal", 0);
    }
    const { error: removeError } = await removal;
    if (removeError) {
      throw new Error(removeError.message);
    }
  }
  // The rest point the new way
  if (kind !== "track") {
    const { error: turnError } = await supabase
      .from("weekly_budgets")
      .update({ direction: directionOfKind(kind) })
      .eq("category_id", id)
      .gte("week_start", weekStart);
    if (turnError) {
      throw new Error(turnError.message);
    }
  }

  revalidatePath("/categories");
  revalidatePath("/budget");
  revalidatePath("/dashboard");
  revalidatePath("/trends");
}
