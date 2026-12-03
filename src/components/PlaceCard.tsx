import Link from "next/link";
import type { RefObject } from "react";
import { audioUrl } from "@/lib/audio";
import { pickName, type Lang } from "@/lib/lang";
import type { Piece, Place } from "@/lib/types";
import { PieceAttribution, PlaceAttribution } from "./Attribution";
import PiecePlayer from "./PiecePlayer";
import ReportButton from "./ReportButton";
import { PieceRating } from "./Stars";

export function Listen({ piece }: { piece: Piece }) {
  return (
    <PiecePlayer src={piece.audio_path ? audioUrl(piece.audio_path) : null} title={`Piece by @${piece.author_handle}`} />
  );
}

export type PiecesStatus = "loading" | "error" | "ok";

export default function PlaceCard({
  place,
  pieces,
  lang,
  status = "ok",
  onRetry,
  visited = false,
  audioRef,
  queued = false,
  tapToListen = false,
  onTap,
  userHandle = null,
  fix = null,
  ownRatings = {},
  onRated,
}: {
  place: Place;
  pieces: Piece[];
  lang: Lang;
  status?: PiecesStatus;
  onRetry?: () => void;
  visited?: boolean;
  // the walking screen's single audio element; without it the card's player has its own
  audioRef?: RefObject<HTMLAudioElement | null>;
  // a piece from another place is still playing; this place's top piece starts when it ends
  queued?: boolean;
  tapToListen?: boolean;
  onTap?: () => void;
  userHandle?: string | null;
  fix?: { lat: number; lng: number; accuracyM: number } | null;
  ownRatings?: Record<string, { stars: number; on_site: boolean }>;
  onRated?: () => void;
}) {
  const top = pieces[0];
  const name = pickName(place.names, lang);
  return (
    <section data-testid="place-card" className="rounded-lg border border-gray-300 p-3 space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{name}</h2>
        {visited && (
          <span data-testid="visited" className="text-sm text-green-700">
            Visited
          </span>
        )}
      </div>
      {status === "loading" ? (
        <p className="text-gray-600">Loading…</p>
      ) : status === "error" ? (
        <button type="button" onClick={onRetry} className="text-left text-sm underline">
          Couldn&apos;t load this. Tap to retry.
        </button>
      ) : top ? (
        <>
          <PieceRating
            key={top.id}
            pieceId={top.id}
            quality={top.quality}
            ratingCount={top.rating_count}
            own={ownRatings[top.id]}
            isAuthor={!!userHandle && userHandle === top.author_handle}
            returnTo="/"
            fix={fix}
            onRated={onRated}
          />
          <p className="line-clamp-3 whitespace-pre-line">{top.text}</p>
          <PieceAttribution url={top.attribution_url} />
          <div className="flex flex-wrap items-baseline gap-3 text-sm text-gray-600">
            <span>
              {top.is_house ? `@${top.author_handle}` : <Link href={`/u/${top.author_handle}`} className="underline">@{top.author_handle}</Link>}
            </span>
            {!(userHandle && userHandle === top.author_handle) && <ReportButton targetType="piece" targetId={top.id} />}
          </div>
          <div className="space-y-1">
            {queued && <p className="text-sm text-gray-600">Another piece is still playing. This one plays next.</p>}
            <PiecePlayer
              src={top.audio_path ? audioUrl(top.audio_path) : null}
              title={`${name}, @${top.author_handle}`}
              shared={audioRef}
            />
            {tapToListen && (
              <button type="button" onClick={onTap} className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white">
                Tap to listen
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="text-gray-600">No pieces here yet.</p>
      )}
      <PlaceAttribution source={place.source} />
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
        <ReportButton targetType="place" targetId={place.id} />
      </div>
    </section>
  );
}
