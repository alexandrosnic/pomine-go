import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const TEST_DOMAIN = "@test.local";
const TEST_PASSWORD = "test-password-123";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}`);
  return v;
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };

export function asAnon(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), opts);
}

export function asService(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), opts);
}

async function signedIn(handle: string, isAdmin: boolean): Promise<SupabaseClient> {
  const svc = asService();
  const email = `${handle}${TEST_DOMAIN}`;
  const created = await svc.auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: true,
  });
  if (created.error && !/already|exists|registered/i.test(created.error.message)) {
    throw created.error;
  }
  const client = asAnon();
  const { data, error } = await client.auth.signInWithPassword({ email, password: TEST_PASSWORD });
  if (error) throw error;
  const { error: upErr } = await svc
    .from("profiles")
    .update({ handle, is_admin: isAdmin })
    .eq("id", data.user.id);
  if (upErr) throw upErr;
  return client;
}

export function asUser(handle: string): Promise<SupabaseClient> {
  return signedIn(handle, false);
}

export function asAdmin(handle = "site_admin"): Promise<SupabaseClient> {
  return signedIn(handle, true);
}

export async function userId(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw error ?? new Error("not signed in");
  return data.user.id;
}

// Clears app tables and test auth users; keeps the seeded `nicosia` city and `guide` profile.
export async function resetDb(): Promise<void> {
  const svc = asService();
  const NONE = "00000000-0000-0000-0000-000000000000";
  for (const table of ["reports", "ratings", "visits", "piece_renditions", "pieces", "places"]) {
    // piece_renditions / ratings / visits have no id column, so filter on a column they do have
    const col =
      table === "piece_renditions" ? "piece_id" : table === "ratings" ? "piece_id" : table === "visits" ? "user_id" : "id";
    const { error } = await svc.from(table).delete().neq(col, NONE);
    if (error) throw error;
  }
  for (let page = 1; ; page++) {
    const { data, error } = await svc.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) {
      if (u.email?.endsWith(TEST_DOMAIN)) {
        const { error: delErr } = await svc.auth.admin.deleteUser(u.id);
        if (delErr) throw delErr;
      }
    }
    if (data.users.length < 200) break;
  }
}
