"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deletePiece, retryRenditions } from "@/app/actions/pieces";

// Shown to a piece's author (and "Try again" to admins) on the place page. The actions check
// the caller again on the server.
export default function PieceActions({
  pieceId,
  placeId,
  isAuthor,
  audioMissing,
}: {
  pieceId: string;
  placeId: string;
  isAuthor: boolean;
  audioMissing: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    const res = await retryRenditions(pieceId);
    setBusy(false);
    if (res.ok) router.refresh();
    else setError(res.error);
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await deletePiece(pieceId);
    setBusy(false);
    if (res.ok) router.refresh();
    else setError(res.error);
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      {audioMissing && (
        <button type="button" onClick={retry} disabled={busy} className="underline disabled:opacity-60">
          Try again
        </button>
      )}
      {isAuthor && !confirming && (
        <>
          <Link href={`/add/piece/${placeId}?edit=${pieceId}`} className="underline">
            Edit
          </Link>
          <button type="button" onClick={() => setConfirming(true)} className="underline">
            Delete
          </button>
        </>
      )}
      {isAuthor && confirming && (
        <>
          <span>Delete this piece?</span>
          <button type="button" onClick={remove} disabled={busy} className="rounded bg-red-600 px-2 py-1 text-white disabled:opacity-60">
            Yes, delete
          </button>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="underline">
            Cancel
          </button>
        </>
      )}
      {error && <span role="alert" className="text-red-700">{error}</span>}
    </div>
  );
}
