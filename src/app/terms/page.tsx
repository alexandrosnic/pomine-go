import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <main className="max-w-prose space-y-4 p-3">
      <p role="note" className="rounded bg-amber-100 p-2 text-sm font-semibold text-amber-900">
        Draft, pending owner review
      </p>
      <h1 className="text-xl font-semibold">Terms of use</h1>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Who can use the app</h2>
        <p>Anyone can browse, read and listen without an account. To post, rate or record a visit you need an account, and you must be 16 or older.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Your pieces</h2>
        <p>You keep ownership of the pieces you write. By posting one you give the app a licence to store, translate, voice and show it to other people.</p>
        <p>A piece must be your own words and must not infringe anyone else&apos;s rights.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Moderation</h2>
        <p>Content may be hidden or removed, for example after a report. Anyone signed in can report a piece or a place.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Deleting your account</h2>
        <p>You can delete your account at any time with the Delete my account button on your profile. This removes your pieces and your ratings.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Sources</h2>
        <p>Starter pieces come from Wikipedia under the <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer" className="underline">CC BY-SA</a> licence, and each links to its article. Map data comes from OpenStreetMap contributors under the <a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener noreferrer" className="underline">ODbL</a>.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">As is</h2>
        <p>The service is provided as is, without promises that it is always available or that places and pieces are accurate. Look around you and stay safe while you walk.</p>
      </section>

      <section className="space-y-1">
        <h2 className="text-lg font-semibold">Contact</h2>
        <p>Contact: [owner to add contact address]</p>
        <p className="text-sm">See also the <Link href="/privacy" className="underline">privacy notice</Link>.</p>
      </section>
    </main>
  );
}
