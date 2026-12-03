"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type DeleteAccountResult = { ok: false; error: "confirm" | "failed" };

// Deletes the caller's own account: their audio objects first (storage is not covered by the
// database cascades), then the auth user, which removes the profile, pieces, ratings, visits and reports.
export async function deleteAccount(confirmHandle: string): Promise<DeleteAccountResult> {
  const user = await requireUser("/");
  if (typeof confirmHandle !== "string" || confirmHandle.trim().toLowerCase() !== user.handle) {
    return { ok: false, error: "confirm" };
  }
  const admin = createAdminClient();
  const storage = admin.storage.from("audio");
  const { data: mine, error } = await admin.from("pieces").select("id").eq("author_id", user.id);
  if (error) return { ok: false, error: "failed" };
  for (const { id } of mine ?? []) {
    const { data: files } = await storage.list(`gen/${id}`);
    const paths = [`own/${id}`, ...(files ?? []).map((f) => `gen/${id}/${f.name}`)];
    const removed = await storage.remove(paths);
    if (removed.error) return { ok: false, error: "failed" };
  }
  const del = await admin.auth.admin.deleteUser(user.id);
  if (del.error) return { ok: false, error: "failed" };
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/?notice=account-deleted");
}
