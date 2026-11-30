import { distanceM, isUsableFix } from "./geo";

// A place keeps its card until another place is clearly nearer, so GPS jitter between overlapping places does not flip it.
export const SWITCH_MARGIN_M = 15;

type SurfacePlace = { id: string; lat: number; lng: number; radius_m: number };

export function chooseSurfaced(input: {
  fix: { lat: number; lng: number; accuracyM: number };
  places: SurfacePlace[];
  current: string | null;
  alreadySurfaced: ReadonlySet<string>;
}): string | null {
  const { fix, places, current, alreadySurfaced } = input;
  if (!isUsableFix(fix.accuracyM)) return current;
  let nearest: { id: string; d: number } | null = null;
  let currentD: number | null = null;
  for (const p of places) {
    const d = distanceM(fix, p);
    if (d > p.radius_m) continue;
    if (p.id === current) currentD = d;
    else if (alreadySurfaced.has(p.id)) continue;
    if (!nearest || d < nearest.d) nearest = { id: p.id, d };
  }
  if (!nearest) return null;
  if (currentD !== null && nearest.id !== current && currentD - nearest.d <= SWITCH_MARGIN_M) return current;
  return nearest.id;
}
