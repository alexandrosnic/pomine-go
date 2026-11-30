import { redirect } from "next/navigation";
import WelcomeForm from "./WelcomeForm";
import { getUser } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

export default async function WelcomePage({ searchParams }: PageProps<"/auth/welcome">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  const user = await getUser();
  if (!user) redirect(`/auth/sign-in?next=${encodeURIComponent(next)}`);
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_profile");
  if (data?.[0]?.handle && data[0].accepted_terms_at) redirect(next);
  return (
    <main className="mx-auto w-full max-w-sm p-4">
      <h1 className="mb-2 text-xl font-semibold">Welcome</h1>
      <p className="mb-4 text-sm text-gray-600">Pick a handle. It is shown next to your pieces.</p>
      <WelcomeForm next={next} />
    </main>
  );
}
