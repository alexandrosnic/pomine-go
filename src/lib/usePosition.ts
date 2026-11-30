"use client";
import { useEffect, useState } from "react";

export type Position = {
  status: "pending" | "ok" | "denied" | "unavailable";
  lat?: number;
  lng?: number;
  accuracyM?: number;
};

export function usePosition(): Position {
  const [pos, setPos] = useState<Position>({ status: "pending" });
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPos({ status: "unavailable" });
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) =>
        setPos({ status: "ok", lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      // only a refusal drops the position; a transient error keeps the last good fix
      (e) => setPos((prev) => (e.code === 1 ? { status: "denied" } : prev.status === "ok" ? prev : { status: "unavailable" })),
      { enableHighAccuracy: true },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  return pos;
}
