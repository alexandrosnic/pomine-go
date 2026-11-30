"use client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { markVisited } from "@/app/actions/visits";
import { playSrc, sameSrc } from "./audio";
import { distanceM, isUsableFix } from "./geo";
import { chooseSurfaced } from "./surfacing";
import type { Place } from "./types";

export type Fix = { lat: number; lng: number; accuracyM: number };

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

function silentWav(): string {
  const n = 80;
  const bytes = new Uint8Array(44 + n).fill(0x80);
  const v = new DataView(bytes.buffer);
  "RIFF".split("").forEach((c, i) => v.setUint8(i, c.charCodeAt(0)));
  v.setUint32(4, 36 + n, true);
  "WAVEfmt ".split("").forEach((c, i) => v.setUint8(8 + i, c.charCodeAt(0)));
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  "data".split("").forEach((c, i) => v.setUint8(36 + i, c.charCodeAt(0)));
  v.setUint32(40, n, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

// Called from the toggle tap, the user gesture that lets later automatic playback through on mobile browsers.
// It runs on the screen's one audio element, so the unlock holds for every later piece. With no src yet, a silent clip stands in.
export function unlockAudio(el: HTMLAudioElement | null) {
  if (!el || !el.paused) return;
  const silent = el.hasAttribute("src") ? null : silentWav();
  if (silent) el.src = silent;
  el.muted = true;
  el.play()
    .then(() => el.pause())
    .catch(() => {})
    .finally(() => {
      el.muted = false;
      if (silent && el.src === silent) {
        el.removeAttribute("src");
        el.load();
      }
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

const MEDIA_EVENTS = ["play", "pause", "ended", "emptied"];

// Playback on the walking screen's single audio element: automatic play of the surfaced place's top piece. A piece that is
// already playing finishes first (`queued`); if the browser refuses to start playback, `tapToListen` is true for that place.
export function useWalkAudio(opts: {
  audioRef: RefObject<HTMLAudioElement | null>;
  activeId: string | null;
  pendingId: string | null;
  clearPending: (id: string) => void;
  topSrc: string | null;
  topTitle: string;
}) {
  const { audioRef, activeId, pendingId, clearPending, topSrc, topTitle } = opts;
  const [playingSrc, setPlayingSrc] = useState<string | null>(null);
  const [tapFor, setTapFor] = useState<string | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const sync = () => setPlayingSrc(el.paused ? null : el.src);
    MEDIA_EVENTS.forEach((t) => el.addEventListener(t, sync));
    return () => {
      MEDIA_EVENTS.forEach((t) => el.removeEventListener(t, sync));
      el.pause();
    };
  }, [audioRef]);

  const playNow = useCallback(
    (src: string, title: string, forId: string | null) => {
      const el = audioRef.current;
      if (!el) return;
      playSrc(el, src, title).then(
        () => setTapFor(null),
        () => setTapFor(forId),
      );
    },
    [audioRef],
  );

  useEffect(() => {
    if (!pendingId || pendingId !== activeId || !topSrc) return;
    const el = audioRef.current;
    if (!el) return;
    if (playingSrc) {
      // already listening to this piece, or wait for the current one to end
      if (sameSrc(playingSrc, topSrc)) clearPending(pendingId);
      return;
    }
    playSrc(el, topSrc, topTitle).then(
      () => clearPending(pendingId),
      () => {
        setTapFor(pendingId);
        clearPending(pendingId);
      },
    );
  }, [pendingId, activeId, topSrc, topTitle, playingSrc, audioRef, clearPending]);

  const tap = useCallback(() => {
    if (topSrc) playNow(topSrc, topTitle, activeId);
  }, [topSrc, topTitle, activeId, playNow]);

  const queued = pendingId !== null && pendingId === activeId && playingSrc !== null && topSrc !== null && !sameSrc(playingSrc, topSrc);
  return { queued, playNow, tapToListen: tapFor !== null && tapFor === activeId, tap };
}
