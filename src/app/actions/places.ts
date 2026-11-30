"use server";

import { requireUser } from "@/lib/auth";
import { distanceM } from "@/lib/geo";
import { pickName } from "@/lib/lang";
import { getLang } from "@/lib/lang.server";
import { validatePlaceName } from "@/lib/pieces/validate";
import { createClient } from "@/lib/supabase/server";

export type CreatePlaceResult =
  | { ok: true; placeId: string }
  | { ok: false; error: "invalid" }
  | { ok: false; error: "similar"; places: Array<{ id: string; name: string; distanceM: number }> };

const SIMILAR_M = 30;

// PostgREST returns a geography point as hex EWKB (little-endian, with SRID): 01 | 01000020 | E6100000 | x | y
function pointFromEwkb(hex: unknown): { lat: number; lng: number } | null {
  if (typeof hex !== "string" || !/^[0-9a-fA-F]{50}$/.test(hex)) return null;
  const view = new DataView(Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16)).buffer);
  return { lng: view.getFloat64(9, true), lat: view.getFloat64(17, true) };
}

export async function createPlace(name: string, lat: number, lng: number, confirmNew: boolean): Promise<CreatePlaceResult> {
  await requireUser("/add/place");
  const v = validatePlaceName(name);
  if (!v.ok) return { ok: false, error: "invalid" };
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { ok: false, error: "invalid" };
  }
  const supabase = await createClient();

  if (!confirmNew) {
    const { data, error: nearError } = await supabase.rpc("places_within", { p_lat: lat, p_lng: lng, p_m: SIMILAR_M });
    if (nearError) return { ok: false, error: "invalid" };
    if (data?.length) {
      const lang = await getLang();
      return {
        ok: false,
        error: "similar",
        places: (data as Array<{ id: string; names: Record<string, string>; location: unknown }>).map((p) => {
          const at = pointFromEwkb(p.location);
          return {
            id: p.id,
            name: pickName(p.names, lang),
            distanceM: at ? Math.round(distanceM({ lat, lng }, at)) : 0,
          };
        }),
      };
    }
  }

  // the function validates the name and fixes source, names shape, radius and the rest
  const { data, error } = await supabase.rpc("create_place", { p_name: v.name, p_lat: lat, p_lng: lng });
  if (error || typeof data !== "string") return { ok: false, error: "invalid" };
  return { ok: true, placeId: data };
}
