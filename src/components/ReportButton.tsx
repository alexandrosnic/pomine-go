"use client";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { report } from "@/app/actions/reports";

const MAX = 300;

// A small "Report" control with an inline reason form. Signed-out senders go to sign-in.
export default function ReportButton({ targetType, targetId }: { targetType: "piece" | "place"; targetId: string }) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) return <span className="text-sm text-gray-600">Thanks. We&apos;ll take a look.</span>;
  if (!open) {
    return (
      <button type="button" aria-label={`Report ${targetType}`} onClick={() => setOpen(true)} className="text-sm underline">
        Report
      </button>
    );
  }

  async function send() {
    setBusy(true);
    setError(null);
    const res = await report(targetType, targetId, reason);
    setBusy(false);
    if (res.ok) setSent(true);
    else if (!res.error) router.push(`/auth/sign-in?next=${encodeURIComponent(path)}`);
    else setError(res.error === "rate_limited" ? "You've sent a lot of reports today." : "Couldn't send. Try again.");
  }

  return (
    <div className="space-y-1 text-sm">
      <label className="block">
        <span className="block">What is wrong with this {targetType}?</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={MAX}
          rows={3}
          className="w-full rounded border border-gray-300 p-1"
        />
      </label>
      <p className="text-gray-600">{reason.length}/{MAX}</p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={send}
          disabled={busy || !reason.trim()}
          className="rounded bg-gray-800 px-2 py-1 text-white disabled:opacity-60"
        >
          Send
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className="underline">
          Cancel
        </button>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
