"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { resolveReport, setHidden } from "@/app/actions/reports";
import { retryRenditions } from "@/app/actions/pieces";

export type ReportItem = {
  id: string;
  createdAt: string;
  reporter: string;
  reason: string;
  targetType: "piece" | "place";
  targetId: string;
  content:
    | null
    | { kind: "piece"; place: string; text: string; author: string; hidden: boolean }
    | { kind: "place"; name: string; source: string; hidden: boolean };
};

// One open report with the reported content. Every button calls a server action that checks
// the caller is an admin again. Reason and content render as text.
export default function ReportRow({ item }: { item: ReportItem }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = item.content;

  async function run(f: () => Promise<{ ok: boolean }>) {
    setBusy(true);
    setError(null);
    const res = await f();
    setBusy(false);
    if (res.ok) router.refresh();
    else setError("Couldn't do that. Try again.");
  }

  return (
    <li data-testid="report" className="space-y-1 rounded border border-gray-300 p-3">
      <p className="text-sm text-gray-600">
        {new Date(item.createdAt).toISOString().replace("T", " ").slice(0, 16)} UTC by @{item.reporter} on a {item.targetType}
      </p>
      <p data-testid="report-reason" className="whitespace-pre-line font-medium">{item.reason}</p>
      {!c ? (
        <p>Content was deleted</p>
      ) : c.kind === "piece" ? (
        <div>
          <p className="text-sm">{c.place} (@{c.author}){c.hidden && " - hidden"}</p>
          <p className="whitespace-pre-line">{c.text}</p>
        </div>
      ) : (
        <p>{c.name} ({c.source}){c.hidden && " - hidden"}</p>
      )}
      <div className="flex flex-wrap gap-3 text-sm">
        {c && (
          <button type="button" disabled={busy} onClick={() => run(() => setHidden(item.targetType, item.targetId, !c.hidden))} className="underline disabled:opacity-60">
            {c.hidden ? "Unhide" : "Hide"}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => run(() => resolveReport(item.id))} className="underline disabled:opacity-60">
          Resolve
        </button>
        {c?.kind === "piece" && (
          <button type="button" disabled={busy} onClick={() => run(() => retryRenditions(item.targetId))} className="underline disabled:opacity-60">
            Regenerate audio
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </li>
  );
}
