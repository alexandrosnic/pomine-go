"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { saveOwnRecording } from "@/app/actions/pieces";

const MAX_SECONDS = 180;
const noSubscribe = () => () => {};

type State = "idle" | "recording" | "recorded" | "saving" | "saved";

// Optional: record your own reading of the piece. Renders nothing without MediaRecorder.
export default function Recorder({ pieceId }: { pieceId: string }) {
  const supported = useSyncExternalStore(noSubscribe, () => typeof MediaRecorder !== "undefined", () => false);
  const [state, setState] = useState<State>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const blob = useRef<Blob | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  if (!supported) return null;

  async function start() {
    setMessage(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMessage("The microphone isn't available. Your piece is saved without a recording.");
      return;
    }
    const r = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      blob.current = new Blob(chunks, { type: r.mimeType || "audio/webm" });
      setUrl(URL.createObjectURL(blob.current));
      setState("recorded");
    };
    recorder.current = r;
    r.start();
    setState("recording");
    timer.current = setTimeout(stop, MAX_SECONDS * 1000);
  }

  function stop() {
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  async function save() {
    if (!blob.current) return;
    setState("saving");
    const fd = new FormData();
    fd.set("audio", blob.current, "recording");
    const res = await saveOwnRecording(pieceId, fd);
    if (res.ok) {
      setState("saved");
    } else {
      setMessage(res.error);
      setState("recorded");
    }
  }

  return (
    <section className="space-y-2" aria-label="Record your own audio">
      <h2 className="font-medium">Record it yourself (optional)</h2>
      {state === "idle" && (
        <button type="button" onClick={start} className="rounded bg-gray-200 px-3 py-2 text-sm font-medium">
          Start recording
        </button>
      )}
      {state === "recording" && (
        <button type="button" onClick={stop} className="rounded bg-red-600 px-3 py-2 text-sm font-medium text-white">
          Stop (up to 3 minutes)
        </button>
      )}
      {(state === "recorded" || state === "saving") && url && (
        <div className="space-y-2">
          <audio controls src={url} className="w-full" />
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={state === "saving"} className="rounded bg-black px-3 py-2 text-sm text-white disabled:opacity-60">
              Save recording
            </button>
            <button type="button" onClick={() => setState("idle")} disabled={state === "saving"} className="rounded bg-gray-200 px-3 py-2 text-sm">
              Record again
            </button>
          </div>
        </div>
      )}
      {state === "saved" && <p role="status" className="text-sm">Recording saved.</p>}
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
    </section>
  );
}
