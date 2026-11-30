"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
const RESERVED = new Set(["guide", "admin"]);

export type CompleteProfileResult = { ok: true } | { ok: false; error: "taken" | "invalid" | "terms" };

export async function completeProfile(handle: string, acceptedTerms: boolean, is16: boolean): Promise<CompleteProfileResult> {
  if (acceptedTerms !== true || is16 !== true) return { ok: false, error: "terms" };
  const h = typeof handle === "string" ? handle.trim().toLowerCase() : "";
  if (!HANDLE_RE.test(h)) return { ok: false, error: "invalid" };
  if (RESERVED.has(h)) return { ok: false, error: "taken" };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "invalid" };

  const { data, error } = await supabase
    .from("profiles")
    .update({ handle: h, accepted_terms_at: new Date().toISOString() })
    .eq("id", auth.user.id)
    .select("id");
  if (error) return { ok: false, error: error.code === "23505" ? "taken" : "invalid" };
  if (!data?.length) return { ok: false, error: "invalid" };
  return { ok: true };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
