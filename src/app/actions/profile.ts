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
  const { error } = await supabase.rpc("complete_profile", { p_handle: h });
  if (!error) return { ok: true };
  if (error.message.includes("already_complete")) return { ok: true };
  if (error.message.includes("taken")) return { ok: false, error: "taken" };
  return { ok: false, error: "invalid" };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
