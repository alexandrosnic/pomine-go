"use client";
import { useState } from "react";
import { deleteAccount } from "@/app/actions/account";

// "Delete my account" with a confirmation step that requires typing the handle.
export default function DeleteAccount({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded border border-red-700 px-3 py-1 text-sm text-red-700">
        Delete my account
      </button>
    );
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    const res = await deleteAccount(typed);
    // on success the action redirects and this line is never reached
    setBusy(false);
    if (res) setError(res.error === "confirm" ? "That is not your handle." : "Couldn't delete the account. Try again.");
  }

  return (
    <div className="space-y-2 rounded border border-red-700 p-3 text-sm">
      <p>This removes your account, your pieces, your ratings and your visits. It cannot be undone.</p>
      <label className="block">
        <span className="block">Type your handle to confirm</span>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          className="w-full rounded border border-gray-300 p-1"
        />
      </label>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={confirm}
          disabled={busy || typed.trim().toLowerCase() !== handle}
          className="rounded bg-red-700 px-3 py-1 text-white disabled:opacity-60"
        >
          Delete forever
        </button>
        <button type="button" onClick={() => { setOpen(false); setTyped(""); setError(null); }} disabled={busy} className="underline">
          Cancel
        </button>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
