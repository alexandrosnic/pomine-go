"use client";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";

import { pickName, type Lang } from "@/lib/lang";
import type { LatLng } from "@/lib/geo";
import type { Place } from "@/lib/types";

// The bundler cannot resolve MapLibre's built-in worker URL, so point it at the bundled worker file.
maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

export type Bounds = { west: number; south: number; east: number; north: number };

type Props = {
  center: LatLng;
  user: LatLng | null;
  places: Place[];
  lang: Lang;
  onSelect: (id: string) => void;
  onBounds: (b: Bounds) => void;
};

export default function Map({ center, user, places, lang, onSelect, onBounds }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const userMarker = useRef<maplibregl.Marker | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const cb = useRef({ onSelect, onBounds });
  useEffect(() => {
    cb.current = { onSelect, onBounds };
  });
  const initialCenter = useRef(center);

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [initialCenter.current.lng, initialCenter.current.lat],
      zoom: 15,
      attributionControl: { compact: false },
    });
    map.current = m;
    const report = () => {
      const b = m.getBounds();
      cb.current.onBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };
    m.on("moveend", report);
    report();
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // recentre when the first fix arrives (or the centre otherwise changes)
  useEffect(() => {
    map.current?.jumpTo({ center: [center.lng, center.lat] });
  }, [center.lat, center.lng]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    userMarker.current?.remove();
    userMarker.current = null;
    if (user) {
      const dot = document.createElement("div");
      dot.setAttribute("aria-label", "Your position");
      dot.className = "h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow";
      userMarker.current = new maplibregl.Marker({ element: dot }).setLngLat([user.lng, user.lat]).addTo(m);
    }
  }, [user]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((x) => x.remove());
    markers.current = places.map((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", pickName(p.names, lang));
      b.className = "h-6 w-6 rounded-full border-2 border-white bg-red-600 shadow";
      b.addEventListener("click", () => cb.current.onSelect(p.id));
      return new maplibregl.Marker({ element: b }).setLngLat([p.lng, p.lat]).addTo(m);
    });
  }, [places, lang]);

  return <div ref={el} className="h-72 w-full" />;
}
