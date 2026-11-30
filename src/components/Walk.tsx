"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { distanceM, type LatLng } from "@/lib/geo";
import { pickName } from "@/lib/lang";
import { audioUrl } from "@/lib/audio";
import { createClient } from "@/lib/supabase/client";
import type { NearbyPlace, Piece, Place } from "@/lib/types";
import { useLang } from "@/lib/useLang";
import { usePosition } from "@/lib/usePosition";
import { unlockAudio, useSurfacing, useWalkAudio, useWalkToggle, type Fix } from "@/lib/useWalkMode";
import type { Bounds } from "./Map";
import NowPlaying from "./NowPlaying";
import PlaceCard from "./PlaceCard";

const Map = dynamic(() => import("./Map"), {
  ssr: false,
  loading: () => <div className="h-72 w-full bg-gray-100" />,
});

const DEFAULT_CENTER: LatLng = { lat: 35.174, lng: 33.364 };
const MOVE_REFRESH_M = 25;

export default function Walk({ signedIn = false, userHandle = null }: { signedIn?: boolean; userHandle?: string | null }) {
  const [lang] = useLang();
  const pos = usePosition();
  const [supabase] = useState(() => createClient());
  const [nearby, setNearby] = useState<NearbyPlace[]>([]);
  const [markers, setMarkers] = useState<Place[]>([]);
  // a tapped place stays open until the next place is surfaced (n changes)
  const [manual, setManual] = useState<{ place: Place; n: number } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [walkMode, setWalkMode] = useWalkToggle();
  const [fetched, setFetched] = useState<{
    key: string;
    pieces: Piece[];
    failed: boolean;
    own: Record<string, { stars: number; on_site: boolean }>;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const [rated, setRated] = useState(0);
  const lastQuery = useRef<LatLng | null>(null);
  const nearbySeq = useRef(0);
  const boundsSeq = useRef(0);

  const fix = useMemo<LatLng | null>(
    () => (pos.status === "ok" && pos.lat !== undefined && pos.lng !== undefined ? { lat: pos.lat, lng: pos.lng } : null),
    [pos.status, pos.lat, pos.lng],
  );
  const surfFix = useMemo<Fix | null>(
    () => (fix && pos.accuracyM !== undefined ? { ...fix, accuracyM: pos.accuracyM } : null),
    [fix, pos.accuracyM],
  );
  const locationOff = pos.status === "denied" || pos.status === "unavailable";

  useEffect(() => {
    if (!fix) return;
    if (lastQuery.current && distanceM(lastQuery.current, fix) <= MOVE_REFRESH_M) return;
    const seq = ++nearbySeq.current;
    supabase.rpc("places_nearby", { p_lat: fix.lat, p_lng: fix.lng }).then(({ data, error }) => {
      // only a successful, still-latest response counts as the last query
      if (error || !data || seq !== nearbySeq.current) return;
      lastQuery.current = fix;
      setNearby(data as NearbyPlace[]);
    });
  }, [fix, supabase]);

  const onBounds = useCallback(
    (b: Bounds) => {
      const seq = ++boundsSeq.current;
      supabase
        .rpc("places_in_bounds", { p_west: b.west, p_south: b.south, p_east: b.east, p_north: b.north })
        .then(({ data, error }) => {
          if (!error && data && seq === boundsSeq.current) setMarkers(data as Place[]);
        });
    },
    [supabase],
  );

  const mapPlaces = useMemo(() => {
    const byId = new globalThis.Map<string, Place>();
    [...markers, ...nearby].forEach((p) => byId.set(p.id, p));
    return [...byId.values()];
  }, [markers, nearby]);

  const surfacing = useSurfacing({ fix: surfFix, nearby, known: mapPlaces, signedIn, walkMode, supabase });
  const surfaced = nearby.find((p) => p.id === surfacing.surfacedId) ?? null;
  const selected = manual && manual.n === surfacing.surfaceN ? manual.place : null;
  const active: Place | null = selected ?? surfaced ?? (locationOff ? null : nearby[0] ?? null);
  const activeId = active?.id ?? null;

  useEffect(() => {
    if (!activeId) return;
    let stale = false;
    supabase.rpc("pieces_for_place", { p_place_id: activeId, p_lang: lang }).then(async ({ data, error }) => {
      const list = error || !data ? [] : (data as Piece[]);
      // the reader's own ratings of these pieces (row level security allows only their own rows)
      const own: Record<string, { stars: number; on_site: boolean }> = {};
      if (signedIn && list.length) {
        const { data: mine } = await supabase
          .from("ratings")
          .select("piece_id, stars, on_site")
          .in("piece_id", list.map((p) => p.id));
        (mine ?? []).forEach((r) => (own[r.piece_id as string] = { stars: r.stars as number, on_site: r.on_site as boolean }));
      }
      if (stale) return;
      setFetched({ key: `${activeId}:${lang}`, pieces: list, failed: !!error || !data, own });
    });
    return () => {
      stale = true;
    };
  }, [activeId, lang, supabase, retry, rated, signedIn]);

  const current = fetched && fetched.key === `${activeId}:${lang}` ? fetched : null;
  const pieces = current?.pieces ?? [];
  const status = !current ? "loading" : current.failed ? "error" : "ok";
  const choose = (p: Place) => setManual({ place: p, n: surfacing.surfaceN });
  const select = (id: string) => {
    const p = mapPlaces.find((x) => x.id === id);
    if (p) choose(p);
  };
  const topPath = status === "ok" ? pieces[0]?.audio_path : null;
  const topSrc = topPath ? audioUrl(topPath) : null;
  const topTitle = active ? `${pickName(active.names, lang)}, @${pieces[0]?.author_handle ?? ""}` : "";
  const walkAudio = useWalkAudio({
    audioRef,
    activeId,
    pendingId: surfacing.pendingId,
    clearPending: surfacing.clearPending,
    topSrc,
    topTitle,
  });
  const toggleWalkMode = () => {
    setWalkMode(!walkMode);
    if (walkMode) return;
    // standing inside a surfaced place: play its piece now; otherwise just unlock the audio element for later
    if (surfacing.surfacedId && surfacing.surfacedId === activeId && topSrc && audioRef.current?.paused) {
      walkAudio.playNow(topSrc, topTitle, activeId);
    } else unlockAudio(audioRef.current);
  };
  const retryPieces = () => {
    setFetched(null);
    setRetry((n) => n + 1);
  };

  return (
    <div className="space-y-3">
      <audio ref={audioRef} preload="metadata" hidden />
      <Map
        center={fix ?? DEFAULT_CENTER}
        user={fix}
        places={mapPlaces}
        lang={lang}
        onSelect={select}
        onBounds={onBounds}
      />
      <NowPlaying audioRef={audioRef} />
      <div className="px-3 space-y-3 pb-6">
        <button
          type="button"
          aria-pressed={walkMode}
          onClick={toggleWalkMode}
          className={`rounded px-3 py-1 text-sm font-medium ${walkMode ? "bg-blue-600 text-white" : "bg-gray-200"}`}
        >
          Walk mode
        </button>
        {locationOff ? (
          <p role="status" className="rounded bg-amber-100 p-2 text-sm">
            Location is off. Tap a place on the map.
          </p>
        ) : (
          <ul className="divide-y divide-gray-200">
            {nearby.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  data-testid="nearby-item"
                  onClick={() => choose(p)}
                  className="flex w-full justify-between py-2 text-left"
                >
                  <span>{pickName(p.names, lang)}</span>
                  <span className="text-sm text-gray-600">{Math.round(p.distance_m)} m</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Link href="/add/place" className="block text-sm underline">
          Add a place
        </Link>
        {active && (
          <PlaceCard
            place={active}
            pieces={pieces}
            lang={lang}
            status={status}
            onRetry={retryPieces}
            visited={surfacing.visited.has(active.id)}
            audioRef={audioRef}
            queued={walkAudio.queued}
            tapToListen={walkAudio.tapToListen}
            onTap={walkAudio.tap}
            userHandle={userHandle}
            fix={surfFix}
            ownRatings={current?.own}
            onRated={() => setRated((n) => n + 1)}
          />
        )}
      </div>
    </div>
  );
}
