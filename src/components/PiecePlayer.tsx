"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { playSrc, sameSrc } from "@/lib/audio";

type Props = {
  src: string | null;
  title: string;
  onEnded?: () => void;
  // Walking screen: one `<audio>` that lives for the whole screen. The player only drives it (by setting its src).
  // Without it the player renders its own element, and starting it pauses any other player.
  shared?: RefObject<HTMLAudioElement | null>;
};

let playingOwn: HTMLAudioElement | null = null;
const EVENTS = ["play", "pause", "ended", "emptied", "loadstart", "timeupdate", "loadedmetadata", "durationchange"];

export default function PiecePlayer({ src, title, onEnded, shared }: Props) {
  const own = useRef<HTMLAudioElement | null>(null);
  const [s, setS] = useState({ cur: null as string | null, playing: false, at: 0, total: 0 });
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  });

  useEffect(() => {
    const a = shared ? shared.current : own.current;
    if (!a) return;
    const sync = (e?: Event) => {
      if (!shared && e?.type === "play") {
        if (playingOwn && playingOwn !== a) playingOwn.pause();
        playingOwn = a;
      }
      if (e?.type === "ended" && (!shared || sameSrc(a.src, src))) onEndedRef.current?.();
      setS({ cur: a.src, playing: !a.paused, at: a.currentTime, total: a.duration || 0 });
    };
    EVENTS.forEach((t) => a.addEventListener(t, sync));
    sync(); // pick up a piece that is already playing when this player mounts or its src changes
    return () => {
      EVENTS.forEach((t) => a.removeEventListener(t, sync));
      if (!shared) a.pause(); // leaving the page stops this player's own audio
    };
  }, [shared, src]);

  if (!src) return <span className="text-sm text-gray-500">Audio not ready</span>;

  const mine = shared ? sameSrc(s.cur, src) : true;
  const playing = mine && s.playing;
  const toggle = () => {
    const a = shared ? shared.current : own.current;
    if (!a) return;
    if (shared && !sameSrc(a.src, src)) {
      playSrc(a, src, title).catch(() => {});
    } else if (a.paused) a.play().catch(() => {});
    else a.pause();
  };

  return (
    <div className="flex items-center gap-2">
      {!shared && <audio ref={own} src={src} preload="metadata" aria-label={title} />}
      <button type="button" onClick={toggle} className="rounded bg-gray-200 px-3 py-1 text-sm font-medium">
        {playing ? "Pause" : "Listen"}
      </button>
      <progress className="h-2 flex-1" max={mine && s.total ? s.total : 1} value={mine ? s.at : 0} aria-label="Progress" />
    </div>
  );
}
