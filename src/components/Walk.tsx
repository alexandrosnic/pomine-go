"use client";
import dynamic from "next/dynamic";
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fetched, setFetched] = useState<{ key: string; pieces: Piece[] } | null>(null);
  const lastQuery = useRef<LatLng | null>(null);

  const fix = useMemo<LatLng | null>(
    () => (pos.status === "ok" && pos.lat !== undefined && pos.lng !== undefined ? { lat: pos.lat, lng: pos.lng } : null),
    [pos.status, pos.lat, pos.lng],
  );
  const locationOff = pos.status === "denied" || pos.status === "unavailable";

  useEffect(() => {
    if (!fix) return;
    if (lastQuery.current && distanceM(lastQuery.current, fix) <= MOVE_REFRESH_M) return;
    lastQuery.current = fix;
    supabase.rpc("places_nearby", { p_lat: fix.lat, p_lng: fix.lng }).then(({ data }) => {
      if (data) setNearby(data as NearbyPlace[]);
    });
  }, [fix, supabase]);

  const onBounds = useCallback((b: Bounds) => {
    supabase
      .rpc("places_in_bounds", { p_west: b.west, p_south: b.south, p_east: b.east, p_north: b.north })
      .then(({ data }) => {
        if (data) setMarkers(data as Place[]);
      });
  }, [supabase]);

  const activeId = selectedId ?? (locationOff ? null : nearby[0]?.id ?? null);
  const active: Place | undefined =
    nearby.find((p) => p.id === activeId) ?? markers.find((p) => p.id === activeId);

  useEffect(() => {
    if (!activeId) return;
    let stale = false;
    supabase.rpc("pieces_for_place", { p_place_id: activeId, p_lang: lang }).then(({ data }) => {
      if (!stale && data) setFetched({ key: `${activeId}:${lang}`, pieces: data as Piece[] });
    });
    return () => {
      stale = true;
    };
  }, [activeId, lang, supabase]);

  const pieces = fetched && fetched.key === `${activeId}:${lang}` ? fetched.pieces : [];
  const mapPlaces = useMemo(() => {
    const byId = new globalThis.Map<string, Place>();
    [...markers, ...nearby].forEach((p) => byId.set(p.id, p));
    return [...byId.values()];
  }, [markers, nearby]);

  return (
    <div className="space-y-3">
      <Map
        center={fix ?? DEFAULT_CENTER}
        user={fix}
        places={mapPlaces}
        lang={lang}
        onSelect={setSelectedId}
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
                  onClick={() => setSelectedId(p.id)}
                  className="flex w-full justify-between py-2 text-left"
                >
                  <span>{pickName(p.names, lang)}</span>
                  <span className="text-sm text-gray-600">{Math.round(p.distance_m)} m</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {active && <PlaceCard place={active} pieces={pieces} lang={lang} />}
      </div>
    </div>
  );
}
