export type LatLng = { lat: number; lng: number };

export const NEARBY_M = 300;
export const MAX_FIX_ACCURACY_M = 75;

export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function isUsableFix(accuracyM: number): boolean {
  return accuracyM <= MAX_FIX_ACCURACY_M;
}
