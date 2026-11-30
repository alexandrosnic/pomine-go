"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ratePiece } from "@/app/actions/ratings";
import { usePosition } from "@/lib/usePosition";

const STARS = [1, 2, 3, 4, 5] as const;

// Five stars. Interactive: `value` is the reader's own rating. Read-only: `value` is the quality.
export default function Stars({
  value,
  onRate,
  readOnly = false,
  disabled = false,
  label,
}: {
  value: number;
  onRate?: (stars: 1 | 2 | 3 | 4 | 5) => void;
  readOnly?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  if (readOnly) {
    return (
      <span role="img" aria-label={label} className="text-amber-600">
        {STARS.map((s) => (
          <span key={s} aria-hidden="true">
            {s <= Math.round(value) ? "★" : "☆"}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="inline-flex text-amber-600">
      {STARS.map((s) => (
        <button
          key={s}
          type="button"
          disabled={disabled}
          aria-pressed={s === value}
          aria-label={s === 1 ? "Rate 1 star" : `Rate ${s} stars`}
          onClick={() => onRate?.(s)}
          className="px-1 py-1 text-xl leading-none"
        >
          {s <= value ? "★" : "☆"}
        </button>
      ))}
    </span>
  );
}

// A piece's quality, count and the stars a reader rates it with. Authors see read-only stars.
export function PieceRating({
  pieceId,
  quality,
  ratingCount,
  own,
  isAuthor,
  returnTo,
  fix,
  onRated,
}: {
  pieceId: string;
  quality: number | string;
  ratingCount: number;
  own?: { stars: number; on_site: boolean } | null;
  isAuthor: boolean;
  returnTo: string;
  // the reader's latest location fix, sent with the rating when there is one
  fix?: { lat: number; lng: number; accuracyM: number } | null;
  onRated?: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const q = Number(quality).toFixed(1);
  const text = `${q} (${ratingCount})`;

  if (isAuthor) {
    const label = `${q} out of 5, ${ratingCount} ${ratingCount === 1 ? "rating" : "ratings"}`;
    return (
      <span className="inline-flex items-center gap-2 text-sm">
        <Stars value={Number(quality)} readOnly label={label} />
        <span className="text-amber-600">{text}</span>
      </span>
    );
  }

  async function rate(stars: 1 | 2 | 3 | 4 | 5) {
    setSaving(true);
    setFailed(false);
    const res = await ratePiece(pieceId, stars, fix ?? undefined).catch(() => ({ ok: false as const, error: "failed" as const }));
    setSaving(false);
    if (res.ok) (onRated ?? router.refresh)();
    else if (res.error === "signed_out") router.push(`/auth/sign-in?next=${encodeURIComponent(returnTo)}`);
    else setFailed(true);
  }

  return (
    <div className="space-y-1" data-fix-accuracy={fix ? fix.accuracyM : undefined}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Stars value={own?.stars ?? 0} onRate={rate} disabled={saving} />
        <span className="text-amber-600">{text}</span>
        {own?.on_site && <span className="text-xs text-green-700">rated here</span>}
      </div>
      {failed && (
        <p role="alert" className="text-sm">
          Couldn&apos;t save your rating. Try again.
        </p>
      )}
    </div>
  );
}

// For screens without a position of their own (the place page).
export function PieceRatingHere(props: Omit<React.ComponentProps<typeof PieceRating>, "fix">) {
  const pos = usePosition();
  const fix =
    pos.status === "ok" && pos.lat !== undefined && pos.lng !== undefined && pos.accuracyM !== undefined
      ? { lat: pos.lat, lng: pos.lng, accuracyM: pos.accuracyM }
      : null;
  return <PieceRating {...props} fix={fix} />;
}
