"use client";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { LatLng } from "@/lib/geo";

maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

// The pin is the map centre under a fixed crosshair: move the map to place it.
export default function PinMap({ start, onMove }: { start: LatLng; onMove: (c: LatLng) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const initial = useRef(start);
  const cb = useRef(onMove);
  useEffect(() => {
    cb.current = onMove;
  });

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [initial.current.lng, initial.current.lat],
      zoom: 17,
      attributionControl: { compact: false },
    });
    const report = () => {
      const c = m.getCenter();
      cb.current({ lat: c.lat, lng: c.lng });
    };
    m.on("move", report);
    report();
    return () => m.remove();
  }, []);

  return (
    <div className="relative h-80 w-full">
      <div ref={el} className="h-full w-full" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-red-600 after:absolute after:left-1/2 after:top-1/2 after:h-1.5 after:w-1.5 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-red-600"
      />
    </div>
  );
}
