import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type Profile = { id: string; handle: string | null; isAdmin: boolean; acceptedTerms: boolean };

async function loadProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data, error } = await supabase.rpc("my_profile");
  if (error || !data?.[0]) return null;
  const row = data[0] as { id: string; handle: string | null; is_admin: boolean; accepted_terms_at: string | null };
  return { id: row.id, handle: row.handle, isAdmin: row.is_admin, acceptedTerms: row.accepted_terms_at !== null };
}

export async function getUser(): Promise<{ id: string; handle: string | null; isAdmin: boolean } | null> {
  const p = await loadProfile();
  return p && { id: p.id, handle: p.handle, isAdmin: p.isAdmin };
}

export async function requireUser(returnTo: string): Promise<{ id: string; handle: string; isAdmin: boolean }> {
  const p = await loadProfile();
  const next = encodeURIComponent(returnTo);
  if (!p) redirect(`/auth/sign-in?next=${next}`);
  if (!p.handle || !p.acceptedTerms) redirect(`/auth/welcome?next=${next}`);
  return { id: p.id, handle: p.handle, isAdmin: p.isAdmin };
}
