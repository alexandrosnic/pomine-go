"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPlace } from "@/app/actions/places";
import type { LatLng } from "@/lib/geo";
import { usePosition } from "@/lib/usePosition";

const PinMap = dynamic(() => import("./PinMap"), {
  ssr: false,
  loading: () => <div className="h-80 w-full bg-gray-100" />,
});

const WAIT_FOR_FIX_MS = 3000;
const DEFAULT_CENTER: LatLng = { lat: 35.174, lng: 33.364 };

type Similar = Array<{ id: string; name: string; distanceM: number }>;

export default function PlaceForm() {
  const router = useRouter();
  const pos = usePosition();
  const [name, setName] = useState("");
  const [pin, setPin] = useState<LatLng | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [similar, setSimilar] = useState<Similar | null>(null);
  const [gaveUp, setGaveUp] = useState(false);

  // an unanswered location prompt must not block the form
  useEffect(() => {
    const t = setTimeout(() => setGaveUp(true), WAIT_FOR_FIX_MS);
    return () => clearTimeout(t);
  }, []);

  async function submit(confirmNew: boolean) {
    if (!pin) return;
    setBusy(true);
    setError(null);
    const res = await createPlace(name, pin.lat, pin.lng, confirmNew);
    if (res.ok) {
      router.push(`/add/piece/${res.placeId}`);
      return;
    }
    setBusy(false);
    if (res.error === "similar") setSimilar(res.places);
    else setError("Enter a name of 2 to 80 characters.");
  }

  const waiting = pos.status === "pending" && !gaveUp;
  const start: LatLng =
    pos.status === "ok" && pos.lat !== undefined && pos.lng !== undefined ? { lat: pos.lat, lng: pos.lng } : DEFAULT_CENTER;

  return (
    <>
      {similar && (
        <div className="space-y-3">
          <h2 className="font-medium">Is it one of these?</h2>
          <ul className="divide-y divide-gray-200">
            {similar.map((p) => (
              <li key={p.id}>
                <Link href={`/add/piece/${p.id}`} data-testid="similar-place" className="flex justify-between py-2">
                  <span>{p.name}</span>
                  <span className="text-sm text-gray-600">{p.distanceM} m</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => submit(true)} className="rounded bg-black px-3 py-2 text-white disabled:opacity-60">
              No, it&apos;s new
            </button>
            <button type="button" disabled={busy} onClick={() => setSimilar(null)} className="rounded bg-gray-200 px-3 py-2">
              Move the pin
            </button>
          </div>
        </div>
      )}
      {/* stays mounted while the list shows, so the pin keeps its place */}
      <form
        hidden={!!similar}
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
        className="space-y-3"
      >
        <p className="text-sm">Move the map so the cross sits on the place.</p>
        {waiting ? <div className="h-80 w-full bg-gray-100" /> : <PinMap start={start} onMove={setPin} />}
        <label className="flex flex-col gap-1 text-sm">
          Name of the place
          <input value={name} onChange={(e) => setName(e.target.value)} className="rounded border border-gray-400 p-2 text-base" />
        </label>
        <button type="submit" disabled={busy || waiting || !pin} className="w-full rounded bg-black px-3 py-2 text-white disabled:opacity-60">
          Add this place
        </button>
        {error && <p role="alert" data-testid="form-error" className="text-sm text-red-700">{error}</p>}
      </form>
    </>
  );
}
