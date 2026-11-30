"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { completeProfile } from "@/app/actions/profile";

const MESSAGES = {
  taken: "That handle is already taken.",
  invalid: "Use 3 to 20 characters: letters, digits or underscore.",
  terms: "Please confirm you are 16 or older and accept the terms of use.",
} as const;

export default function WelcomeForm({ next }: { next: string }) {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [is16, setIs16] = useState(false);
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<keyof typeof MESSAGES | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await completeProfile(handle, terms, is16);
    setBusy(false);
    if (res.ok) {
      router.push(next);
      router.refresh();
    } else {
      setError(res.error);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        Handle
        <input
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          className="rounded border border-gray-400 p-2 text-base"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={is16} onChange={(e) => setIs16(e.target.checked)} />
        I am 16 or older
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        I accept the terms of use
      </label>
      <p className="text-xs text-gray-600">
        Read the <Link href="/terms" className="underline">terms</Link> and the{" "}
        <Link href="/privacy" className="underline">privacy notice</Link>.
      </p>
      <button type="submit" disabled={busy} className="rounded bg-black px-3 py-2 text-white disabled:opacity-60">
        Continue
      </button>
      {error ? (
        <p role="alert" data-testid="form-error" className="text-sm text-red-700">{MESSAGES[error]}</p>
      ) : null}
    </form>
  );
}
