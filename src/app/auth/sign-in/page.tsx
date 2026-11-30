import SignInForm from "./SignInForm";
import { safeNext } from "@/lib/safe-next";

export default async function SignInPage({ searchParams }: PageProps<"/auth/sign-in">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  return (
    <main className="mx-auto w-full max-w-sm p-4">
      <h1 className="mb-2 text-xl font-semibold">Sign in</h1>
      <p className="mb-4 text-sm text-gray-600">
        We email you a sign-in link. No password needed. You only need an account to add places or pieces, rate or report.
      </p>
      {sp.error ? (
        <p role="alert" className="mb-3 text-sm text-red-700">That link did not work. Request a new one.</p>
      ) : null}
      <SignInForm next={next} />
    </main>
  );
}
