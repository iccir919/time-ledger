"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Hide the "Get set up" card for good (stored in user_settings, so it stays hidden on every device)
export async function hideSetup() {
  const supabase = await createClient();
  const { error } = await supabase
    .from("user_settings")
    .upsert({ setup_hidden: true, updated_at: new Date().toISOString() }, { onConflict: "user_id" });

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/dashboard");
}
