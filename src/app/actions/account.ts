"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type DeleteAccountResult = { ok: false; error: "confirm" | "failed" };

// Deletes the caller's own account: the auth user (which removes the profile, pieces, ratings, visits
// and reports), then their audio objects (storage is not covered by the database cascades).
export async function deleteAccount(confirmHandle: string): Promise<DeleteAccountResult> {
  const user = await requireUser("/");
  if (typeof confirmHandle !== "string" || confirmHandle.trim().toLowerCase() !== user.handle) {
    return { ok: false, error: "confirm" };
  }
  const admin = createAdminClient();
  const storage = admin.storage.from("audio");
  const { data: mine, error } = await admin.from("pieces").select("id").eq("author_id", user.id);
  if (error) return { ok: false, error: "failed" };
  // collect the paths first; remove the objects only after the user is gone, so a failure
  // can never leave visible pieces with missing audio
  const paths: string[] = [];
  for (const { id } of mine ?? []) {
    const { data: files } = await storage.list(`gen/${id}`);
    paths.push(`own/${id}`, ...(files ?? []).map((f) => `gen/${id}/${f.name}`));
  }
  const del = await admin.auth.admin.deleteUser(user.id);
  if (del.error) return { ok: false, error: "failed" };
  if (paths.length) {
    const removed = await storage.remove(paths);
    if (removed.error) console.error("deleteAccount: audio objects left behind", paths);
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/?notice=account-deleted");
}
