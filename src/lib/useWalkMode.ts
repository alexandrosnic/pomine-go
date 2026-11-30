"use client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { markVisited } from "@/app/actions/visits";
import { distanceM, isUsableFix } from "./geo";
import { chooseSurfaced } from "./surfacing";
import type { Place } from "./types";

export type Fix = { lat: number; lng: number; accuracyM: number };
export type Playing = { placeId: string; src: string; title: string };

// Walk mode on/off, remembered in localStorage (and in memory when storage is unavailable).
const KEY = "walkMode";
let memory = false;
const listeners = new Set<() => void>();

function readWalkMode(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return memory;
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function useWalkToggle(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, readWalkMode, () => false);
  const set = useCallback((v: boolean) => {
    memory = v;
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      // storage unavailable: the in-memory value is used
    }
    listeners.forEach((l) => l());
  }, []);
  return [on, set];
}

// Called from the toggle tap, the user gesture that lets later automatic playback through on mobile browsers.
export function unlockAudio(el: HTMLAudioElement | null) {
  if (!el || !el.paused) return;
  el.muted = true;
  el.play()
    .then(() => el.pause())
    .catch(() => {})
    .finally(() => {
      el.muted = false;
    });
}

type Surfacing = { id: string | null; n: number; seen: ReadonlySet<string>; pending: string | null };

// Which place is surfaced (its card opens), which place waits for automatic playback, and which places the user has visited.
export function useSurfacing(opts: {
  fix: Fix | null;
  nearby: Place[];
  known: Place[];
  signedIn: boolean;
  walkMode: boolean;
  supabase: SupabaseClient;
}) {
  const { fix, nearby, known, signedIn, walkMode, supabase } = opts;
  const [s, setS] = useState<Surfacing>({ id: null, n: 0, seen: new Set(), pending: null });
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const attempted = useRef(new Set<string>());
  const asked = useRef(new Set<string>());

  // derived during render: a new surfaced place bumps `n`, remembers it for the session and queues playback in walk mode
  const next = fix ? chooseSurfaced({ fix, places: nearby, current: s.id, alreadySurfaced: s.seen }) : s.id;
  if (next !== s.id) {
    setS(next === null ? { ...s, id: null } : { id: next, n: s.n + 1, seen: new Set(s.seen).add(next), pending: walkMode ? next : null });
  }

  const clearPending = useCallback((id: string) => setS((p) => (p.pending === id ? { ...p, pending: null } : p)), []);

  // record a visit, once per place and session, for each place the user is inside with a usable fix; the database decides
  useEffect(() => {
    if (!signedIn || !fix || !isUsableFix(fix.accuracyM)) return;
    for (const p of nearby) {
      if (distanceM(fix, p) > p.radius_m || attempted.current.has(p.id)) continue;
      attempted.current.add(p.id);
      markVisited(p.id, fix.lat, fix.lng, fix.accuracyM).then(
        (ok) => ok && setVisited((prev) => new Set(prev).add(p.id)),
        () => attempted.current.delete(p.id),
      );
    }
  }, [signedIn, fix, nearby]);

  // visits from earlier sessions
  useEffect(() => {
    if (!signedIn) return;
    const ids = known.map((p) => p.id).filter((id) => !asked.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => asked.current.add(id));
    supabase.rpc("my_visited", { p_place_ids: ids }).then(({ data, error }) => {
      if (error || !data) return ids.forEach((id) => asked.current.delete(id));
      setVisited((prev) => new Set([...prev, ...(data as string[])]));
    });
  }, [signedIn, known, supabase]);

  return { surfacedId: s.id, surfaceN: s.n, pendingId: s.pending, clearPending, visited };
}

// Automatic playback of the surfaced place's top piece. A piece already playing for another place finishes first (`held`);
// if the browser refuses to start playback, `tapToListen` is true for that place.
export function useWalkAudio(opts: {
  audioRef: RefObject<HTMLAudioElement | null>;
  activeId: string | null;
  pendingId: string | null;
  clearPending: (id: string) => void;
  topSrc: string | null;
}) {
  const { audioRef, activeId, pendingId, clearPending, topSrc } = opts;
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [tapFor, setTapFor] = useState<string | null>(null);
  const held = pendingId !== null && pendingId === activeId && playing && playing.placeId !== activeId ? playing : null;
  const holding = held !== null;

  useEffect(() => {
    if (!pendingId || pendingId !== activeId || holding || !topSrc) return;
    const el = audioRef.current;
    if (!el) return;
    el.play().then(
      () => clearPending(pendingId),
      () => {
        setTapFor(pendingId);
        clearPending(pendingId);
      },
    );
  }, [pendingId, activeId, holding, topSrc, audioRef, clearPending]);

  const onPlayingChange = useCallback((p: Playing | null) => {
    setPlaying(p);
    if (p) setTapFor(null);
  }, []);
  const tap = useCallback(() => {
    setTapFor(null);
    audioRef.current?.play().catch(() => {});
  }, [audioRef]);

  return { held, onPlayingChange, tapToListen: tapFor !== null && tapFor === activeId, tap };
}
