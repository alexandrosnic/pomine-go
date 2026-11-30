import Link from "next/link";
import type { Ref } from "react";
import { audioUrl } from "@/lib/audio";
import { pickName, type Lang } from "@/lib/lang";
import type { Piece, Place } from "@/lib/types";
import type { Playing } from "@/lib/useWalkMode";
import PiecePlayer from "./PiecePlayer";

export function Stars({ piece }: { piece: Piece }) {
  return (
    <span className="text-sm text-amber-600">
      {"★ "}
      {Number(piece.quality).toFixed(1)} ({piece.rating_count})
    </span>
  );
}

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
  held = null,
  onPlayingChange,
  tapToListen = false,
  onTap,
}: {
  place: Place;
  pieces: Piece[];
  lang: Lang;
  status?: PiecesStatus;
  onRetry?: () => void;
  visited?: boolean;
  audioRef?: Ref<HTMLAudioElement | null>;
  // a piece from another place that is still playing; it finishes before this place's top piece starts
  held?: Playing | null;
  onPlayingChange?: (playing: Playing | null) => void;
  tapToListen?: boolean;
  onTap?: () => void;
}) {
  const top = pieces[0];
  const name = pickName(place.names, lang);
  const topAudio: Playing | null =
    status === "ok" && top?.audio_path
      ? { placeId: place.id, src: audioUrl(top.audio_path), title: `${name}, @${top.author_handle}` }
      : null;
  const player = held ?? topAudio;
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
          <Stars piece={top} />
          <p className="line-clamp-3 whitespace-pre-line">{top.text}</p>
          <p className="text-sm text-gray-600">@{top.author_handle}</p>
          {!top.audio_path && !held && <PiecePlayer src={null} title="" />}
        </>
      ) : (
        <p className="text-gray-600">No pieces here yet.</p>
      )}
      {player && (
        <div className="space-y-1">
          {held && <p className="text-sm text-gray-600">Still playing: {held.title}. This place plays next.</p>}
          <PiecePlayer
            src={player.src}
            title={player.title}
            audioRef={audioRef}
            onPlayingChange={(p) => onPlayingChange?.(p ? player : null)}
          />
          {tapToListen && (
            <button type="button" onClick={onTap} className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white">
              Tap to listen
            </button>
          )}
        </div>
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
