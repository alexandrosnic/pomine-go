"use client";
import { useEffect, useState, type RefObject } from "react";

const EVENTS = ["play", "pause", "ended", "emptied", "loadstart", "loadedmetadata"];

// Pause/play for whatever piece is loaded in the walking screen's audio element, whichever card (if any) is open.
export default function NowPlaying({ audioRef }: { audioRef: RefObject<HTMLAudioElement | null> }) {
  const [now, setNow] = useState<{ title: string; playing: boolean } | null>(null);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const sync = () => {
      const title = a.dataset.title;
      const loaded = !!title && !a.ended && (!a.paused || a.currentTime > 0);
      setNow(loaded ? { title, playing: !a.paused } : null);
    };
    EVENTS.forEach((t) => a.addEventListener(t, sync));
    return () => EVENTS.forEach((t) => a.removeEventListener(t, sync));
  }, [audioRef]);

  if (!now) return null;
  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };
  return (
    <div data-testid="now-playing" className="mx-3 flex items-center justify-between gap-2 rounded bg-gray-100 p-2 text-sm">
      <span>Now playing: {now.title}</span>
      <button type="button" onClick={toggle} className="rounded bg-gray-200 px-3 py-1 font-medium">
        {now.playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}
