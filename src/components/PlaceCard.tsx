import Link from "next/link";
import { pickName, type Lang } from "@/lib/lang";
import type { Piece, Place } from "@/lib/types";

export function audioUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/audio/${path}`;
}

export function Stars({ piece }: { piece: Piece }) {
  return (
    <span className="text-sm text-amber-600">
      {"★ "}
      {Number(piece.quality).toFixed(1)} ({piece.rating_count})
    </span>
  );
}

export function Listen({ piece }: { piece: Piece }) {
  return piece.audio_path ? (
    <audio controls src={audioUrl(piece.audio_path)} className="w-full" />
  ) : (
    <span className="text-sm text-gray-500">Audio not ready</span>
  );
}

export type PiecesStatus = "loading" | "error" | "ok";

export default function PlaceCard({
  place,
  pieces,
  lang,
  status = "ok",
  onRetry,
}: {
  place: Place;
  pieces: Piece[];
  lang: Lang;
  status?: PiecesStatus;
  onRetry?: () => void;
}) {
  const top = pieces[0];
  return (
    <section data-testid="place-card" className="rounded-lg border border-gray-300 p-3 space-y-2">
      <h2 className="text-lg font-semibold">{pickName(place.names, lang)}</h2>
      {status === "loading" ? (
        <p className="text-gray-600">Loading…</p>
      ) : status === "error" ? (
        <button type="button" onClick={onRetry} className="text-left text-sm underline">
          Couldn&apos;t load this. Tap to retry.
        </button>
      ) : top ? (
        <>
          <Stars piece={top} />
          <p className="line-clamp-3 whitespace-pre-line">{top.text}</p>
          <p className="text-sm text-gray-600">@{top.author_handle}</p>
          <div>
            <span className="text-sm font-medium">Listen</span> <Listen piece={top} />
          </div>
        </>
      ) : (
        <p className="text-gray-600">No pieces here yet.</p>
      )}
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`/place/${place.id}`} className="underline">
          Read
        </Link>
        {pieces.length > 1 && (
          <Link href={`/place/${place.id}`} className="underline">
            {pieces.length - 1} more
          </Link>
        )}
        <Link href={`/add/piece/${place.id}`} className="underline">
          Add your own piece
        </Link>
      </div>
    </section>
  );
}
