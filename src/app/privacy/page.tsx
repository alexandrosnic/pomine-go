import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy notice" };

export default function PrivacyPage() {
  return (
    <main className="max-w-prose space-y-4 p-3">
      <p role="note" className="rounded bg-amber-100 p-2 text-sm font-semibold text-amber-900">
        Draft, pending owner review
      </p>
      <h1 className="text-xl font-semibold">Privacy notice</h1>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Your location</h2>
        <p>Your position is used in your browser to show places near you. It is sent to the server only when you rate a piece or record a visit, together with its accuracy, to check that you are at the place.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">What we store</h2>
        <ul className="list-disc pl-5">
          <li>Your email address.</li>
          <li>Your handle.</li>
          <li>Your pieces.</li>
          <li>Your ratings.</li>
          <li>Your visits.</li>
          <li>Your own recordings, if you make any.</li>
        </ul>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Signing in and cookies</h2>
        <p>You sign in with a link sent to your email. The app sets a session cookie to keep you signed in and a language cookie to remember your language. There are no advertising or tracking cookies.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Who processes your data</h2>
        <ul className="list-disc pl-5">
          <li>Supabase stores the data (region: [owner to confirm region]).</li>
          <li>The hosting provider serves the app.</li>
          <li>Google translates pieces and turns them into speech. It receives the text of pieces, not your email.</li>
        </ul>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Deleting your account</h2>
        <p>Open your profile and use Delete my account. You confirm by typing your handle. This removes your account, your pieces, your ratings, your visits and your recordings.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Contact</h2>
        <p>Contact: [owner to add contact address]</p>
        <p className="text-sm">See also the <Link href="/terms" className="underline">terms of use</Link>.</p>
      </section>
    </main>
  );
}
