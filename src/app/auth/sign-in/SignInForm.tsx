"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function SignInForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const { error } = await createClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    setState(error ? "error" : "sent");
  }

  if (state === "sent") {
    return <p role="status">Check your email for the sign-in link.</p>;
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded border border-gray-400 p-2 text-base"
        />
      </label>
      <button type="submit" disabled={state === "sending"} className="rounded bg-black px-3 py-2 text-white disabled:opacity-60">
        Send sign-in link
      </button>
      {state === "error" ? (
        <p role="alert" className="text-sm text-red-700">Could not send the link. Try again in a moment.</p>
      ) : null}
    </form>
  );
}
