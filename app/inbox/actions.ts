"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type InboxResult = { error?: string };

export type Assignment = { eventIds: string[]; categoryId: string };

// The other pages that show uncategorized time. The Inbox itself isn't refreshed, so an
// approved row stays put (with its Undo) until you leave the page.
function revalidateOthers() {
  revalidatePath("/dashboard");
  revalidatePath("/budget");
  revalidatePath("/trends");
}

// Approve one or more rows: each gives its events a category.
// Only events still without one change, so approving twice is harmless.
export async function approveCategories(assignments: Assignment[]): Promise<InboxResult> {
  const supabase = await createClient();

  for (const { eventIds, categoryId } of assignments) {
    if (eventIds.length === 0 || !categoryId) {
      continue;
    }
    const { error } = await supabase
      .from("events")
      .update({ category_id: categoryId })
      .in("id", eventIds)
      .is("category_id", null)
      .eq("ignored", false);
    if (error) {
      return { error: error.message };
    }
  }

  revalidateOthers();
  return {};
}

// Undo an approval: the events go back to having no category
export async function undoCategories(eventIds: string[]): Promise<InboxResult> {
  if (eventIds.length === 0) {
    return {};
  }

  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ category_id: null }).in("id", eventIds);
  if (error) {
    return { error: error.message };
  }

  revalidateOthers();
  return {};
}
// Ignore events: they leave the Inbox and stop counting and showing anywhere.
// Sync never writes this mark, so they stay ignored.
export async function ignoreEvents(eventIds: string[]): Promise<InboxResult> {
  return setIgnored(eventIds, true);
}

// Bring ignored events back: they count again, and go back to the Inbox if they have no category
export async function unignoreEvents(eventIds: string[]): Promise<InboxResult> {
  return setIgnored(eventIds, false);
}

async function setIgnored(eventIds: string[], ignored: boolean): Promise<InboxResult> {
  if (eventIds.length === 0) {
    return {};
  }
  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ ignored }).in("id", eventIds);
  if (error) {
    return { error: error.message };
  }
  revalidateOthers();
  return {};
}
