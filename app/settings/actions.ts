"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Delete the signed-in user's account and everything stored for them.
// 1. Ask Google to revoke Time Register's access, so the stored token stops working anywhere.
// 2. Delete the user. Every table points at the user with "on delete cascade", so their
//    categories, goals, plans, calendars and events are deleted with them.
// The Plan and Log calendars in Google are the user's own and are left alone.
export async function deleteAccount(formData: FormData) {
  // The form asks the user to type "delete" first; check it here too
  if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== "delete") {
    redirect("/settings?error=confirm");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }

  const admin = createAdminClient();

  // Revoke at Google. If it fails (say the token was already revoked), carry on: the account
  // and the stored token are deleted either way, and the user can remove access in Google.
  const { data: tokens } = await admin
    .from("google_tokens")
    .select("refresh_token")
    .eq("user_id", user.id)
    .maybeSingle();
  if (tokens?.refresh_token) {
    try {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: tokens.refresh_token }),
      });
    } catch {
      // Ignore: see above
    }
  }

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    redirect("/settings?error=delete");
  }

  // Clear the session cookies, then show the home page with a note
  await supabase.auth.signOut();
  redirect("/?deleted=1");
}
