"use client";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

type Props = {
  src: string | null;
  title: string;
  onEnded?: () => void;
  onPlayingChange?: (playing: boolean) => void;
  // lets the walking screen start playback and unlock audio on mobile
  audioRef?: Ref<HTMLAudioElement | null>;
};

export default function PiecePlayer({ src, title, onEnded, onPlayingChange, audioRef }: Props) {
  const el = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState({ at: 0, total: 0 });
  useImperativeHandle(audioRef, () => el.current as HTMLAudioElement);
  const onChange = useRef(onPlayingChange);
  useEffect(() => {
    onChange.current = onPlayingChange;
  });
  // leaving the page pauses the audio; the pause event may never reach us, so say it stopped
  const setEl = useCallback((node: HTMLAudioElement | null) => {
    el.current = node;
    return () => {
      node?.pause();
      onChange.current?.(false);
    };
  }, []);

  if (!src) return <span className="text-sm text-gray-500">Audio not ready</span>;

  const report = (v: boolean) => {
    setPlaying(v);
    onPlayingChange?.(v);
  };
  const sync = () => setTime({ at: el.current?.currentTime ?? 0, total: el.current?.duration || 0 });
  const toggle = () => {
    const a = el.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };

  return (
    <div className="flex items-center gap-2">
      <audio
        ref={setEl}
        src={src}
        preload="metadata"
        aria-label={title}
        onPlay={() => report(true)}
        onPause={() => report(false)}
        onEnded={() => {
          report(false);
          onEnded?.();
        }}
        onEmptied={() => {
          report(false);
          setTime({ at: 0, total: 0 });
        }}
        onTimeUpdate={sync}
        onLoadedMetadata={sync}
        onDurationChange={sync}
      />
      <button type="button" onClick={toggle} className="rounded bg-gray-200 px-3 py-1 text-sm font-medium">
        {playing ? "Pause" : "Listen"}
      </button>
      <progress className="h-2 flex-1" max={time.total || 1} value={time.at} aria-label="Progress" />
    </div>
  );
}
