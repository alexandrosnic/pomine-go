import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const fail = NextResponse.redirect(new URL("/auth/sign-in?error=1", url.origin));

  const supabase = await createClient();
  if (tokenHash) {
    const type = url.searchParams.get("type") === "magiclink" ? "magiclink" : "email";
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return fail;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail;
  } else {
    return fail;
  }

  const { data } = await supabase.rpc("my_profile");
  const row = data?.[0] as { handle: string | null; accepted_terms_at: string | null } | undefined;
  const complete = !!row?.handle && !!row?.accepted_terms_at;
  const dest = complete ? next : `/auth/welcome?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(new URL(dest, url.origin));
}
