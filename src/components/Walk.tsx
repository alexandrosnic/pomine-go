"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { distanceM, type LatLng } from "@/lib/geo";
import { pickName } from "@/lib/lang";
import { createClient } from "@/lib/supabase/client";
import type { NearbyPlace, Piece, Place } from "@/lib/types";
import { useLang } from "@/lib/useLang";
import { usePosition } from "@/lib/usePosition";
import type { Bounds } from "./Map";
import PlaceCard from "./PlaceCard";

const Map = dynamic(() => import("./Map"), {
  ssr: false,
  loading: () => <div className="h-72 w-full bg-gray-100" />,
});

const DEFAULT_CENTER: LatLng = { lat: 35.174, lng: 33.364 };
const MOVE_REFRESH_M = 25;

export default function Walk() {
  const [lang] = useLang();
  const pos = usePosition();
  const [supabase] = useState(() => createClient());
  const [nearby, setNearby] = useState<NearbyPlace[]>([]);
  const [markers, setMarkers] = useState<Place[]>([]);
  const [selected, setSelected] = useState<Place | null>(null);
  const [fetched, setFetched] = useState<{ key: string; pieces: Piece[]; failed: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const lastQuery = useRef<LatLng | null>(null);
  const nearbySeq = useRef(0);
  const boundsSeq = useRef(0);

  const fix = useMemo<LatLng | null>(
    () => (pos.status === "ok" && pos.lat !== undefined && pos.lng !== undefined ? { lat: pos.lat, lng: pos.lng } : null),
    [pos.status, pos.lat, pos.lng],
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

  const active: Place | null = selected ?? (locationOff ? null : nearby[0] ?? null);
  const activeId = active?.id ?? null;

  useEffect(() => {
    if (!activeId) return;
    let stale = false;
    supabase.rpc("pieces_for_place", { p_place_id: activeId, p_lang: lang }).then(({ data, error }) => {
      if (stale) return;
      setFetched({ key: `${activeId}:${lang}`, pieces: error || !data ? [] : (data as Piece[]), failed: !!error || !data });
    });
    return () => {
      stale = true;
    };
  }, [activeId, lang, supabase, retry]);

  const current = fetched && fetched.key === `${activeId}:${lang}` ? fetched : null;
  const pieces = current?.pieces ?? [];
  const status = !current ? "loading" : current.failed ? "error" : "ok";
  const mapPlaces = useMemo(() => {
    const byId = new globalThis.Map<string, Place>();
    [...markers, ...nearby].forEach((p) => byId.set(p.id, p));
    return [...byId.values()];
  }, [markers, nearby]);
  const select = (id: string) => {
    const p = mapPlaces.find((x) => x.id === id);
    if (p) setSelected(p);
  };
  const retryPieces = () => {
    setFetched(null);
    setRetry((n) => n + 1);
  };

  return (
    <div className="space-y-3">
      <Map
        center={fix ?? DEFAULT_CENTER}
        user={fix}
        places={mapPlaces}
        lang={lang}
        onSelect={select}
        onBounds={onBounds}
      />
      <div className="px-3 space-y-3 pb-6">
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
                  onClick={() => setSelected(p)}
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
        {active && <PlaceCard place={active} pieces={pieces} lang={lang} status={status} onRetry={retryPieces} />}
      </div>
    </div>
  );
}
