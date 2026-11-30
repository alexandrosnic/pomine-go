"use client";
import Link from "next/link";
import { useState } from "react";
import { editPiece, postPiece, retryRenditions } from "@/app/actions/pieces";
import { countChars, PIECE_MAX, PIECE_MIN } from "@/lib/pieces/validate";
import type { Lang } from "@/lib/lang";
import DictateButton from "./DictateButton";
import Recorder from "./Recorder";

type Renditions = Array<{ lang: Lang; text: boolean; audio: boolean }>;
type FormLang = Lang | "und";

const LANG_OPTIONS: Array<{ value: FormLang; label: string }> = [
  { value: "el", label: "Greek" },
  { value: "en", label: "English" },
  { value: "tr", label: "Turkish" },
  { value: "und", label: "Other" },
];

export default function PieceForm({
  placeId,
  readerLang,
  edit,
}: {
  placeId: string;
  readerLang: Lang;
  edit?: { pieceId: string; text: string; lang: string };
}) {
  const [text, setText] = useState(edit?.text ?? "");
  const [lang, setLang] = useState<FormLang>((edit?.lang as FormLang | undefined) ?? readerLang);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ pieceId: string; renditions: Renditions } | null>(null);
  const [retrying, setRetrying] = useState(false);

  const count = countChars(text.trim());
  const dictationLang: Lang = lang === "und" ? readerLang : lang;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = edit ? await editPiece(edit.pieceId, text, lang) : await postPiece(placeId, text, lang);
    setBusy(false);
    if (res.ok) setDone({ pieceId: res.pieceId, renditions: res.renditions });
    else setError(res.error);
  }

  async function retry() {
    if (!done) return;
    setRetrying(true);
    const res = await retryRenditions(done.pieceId);
    setRetrying(false);
    if (res.ok) setDone({ ...done, renditions: res.renditions });
  }

  if (done) {
    const ready = done.renditions.length > 0 && done.renditions.every((r) => r.audio);
    return (
      <div className="space-y-4">
        <p role="status" className="font-medium">{edit ? "Your piece is updated." : "Your piece is posted."}</p>
        {done.renditions.length > 0 && (
          <ul className="text-sm" data-testid="rendition-status">
            {done.renditions.map((r) => (
              <li key={r.lang}>
                {r.lang.toUpperCase()}: {r.text ? "text ready" : "not translated"}, {r.audio ? "audio ready" : "audio not ready"}
              </li>
            ))}
          </ul>
        )}
        {!ready && (
          <div className="space-y-1">
            <p className="text-sm">Audio not ready</p>
            <button type="button" onClick={retry} disabled={retrying} className="rounded bg-gray-200 px-3 py-2 text-sm disabled:opacity-60">
              Try again
            </button>
          </div>
        )}
        <Recorder pieceId={done.pieceId} />
        <Link href={`/place/${placeId}`} className="block underline">
          Back to the place
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        Language
        <select value={lang} onChange={(e) => setLang(e.target.value as FormLang)} className="rounded border border-gray-400 p-2 text-base">
          {LANG_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Your piece
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          className="rounded border border-gray-400 p-2 text-base"
        />
      </label>
      <div className="flex items-center justify-between text-sm">
        <span data-testid="char-count" className={count > PIECE_MAX ? "text-red-700" : count < PIECE_MIN ? "text-gray-600" : ""}>
          {count} / {PIECE_MAX} (at least {PIECE_MIN})
        </span>
        <DictateButton lang={dictationLang} onText={(chunk) => setText((t) => (t.trim() ? `${t.trim()} ${chunk}` : chunk))} />
      </div>
      <button type="submit" disabled={busy} className="rounded bg-black px-3 py-2 text-white disabled:opacity-60">
        {edit ? "Save changes" : "Post"}
      </button>
      {error && <p role="alert" data-testid="form-error" className="text-sm text-red-700">{error}</p>}
    </form>
  );
}
