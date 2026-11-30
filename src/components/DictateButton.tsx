"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import type { Lang } from "@/lib/lang";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};

const SPEECH_LANG: Record<Lang, string> = { el: "el-GR", en: "en-GB", tr: "tr-TR" };

function ctor(): (new () => Recognition) | undefined {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const noSubscribe = () => () => {};

// Appends final speech results to the text box. Renders nothing without browser support.
export default function DictateButton({ lang, onText }: { lang: Lang; onText: (chunk: string) => void }) {
  const supported = useSyncExternalStore(noSubscribe, () => !!ctor(), () => false);
  const [listening, setListening] = useState(false);
  const [failed, setFailed] = useState(false);
  const rec = useRef<Recognition | null>(null);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const R = ctor();
    if (!R) return;
    const r = new R();
    r.lang = SPEECH_LANG[lang];
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
      }
    };
    r.onend = () => setListening(false);
    r.onerror = () => {
      setFailed(true);
      setListening(false);
    };
    rec.current = r;
    setFailed(false);
    setListening(true);
    r.start();
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={toggle} aria-pressed={listening} className="rounded bg-gray-200 px-3 py-2 text-sm font-medium">
        {listening ? "Stop dictating" : "Dictate"}
      </button>
      {failed && <span className="text-sm text-gray-600">The microphone isn&apos;t available. You can still type.</span>}
    </span>
  );
}
