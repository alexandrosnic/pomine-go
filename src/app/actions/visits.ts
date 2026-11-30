"use server";

import { createClient } from "@/lib/supabase/server";

// Records a visit for the signed-in user. The database decides: record_visit checks the fix accuracy and the place's radius.
export async function markVisited(placeId: string, lat: number, lng: number, accuracyM: number): Promise<boolean> {
  if (typeof placeId !== "string" || ![lat, lng, accuracyM].every(Number.isFinite)) return false;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;
  const { data, error } = await supabase.rpc("record_visit", {
    p_place_id: placeId,
    p_lat: lat,
    p_lng: lng,
    p_accuracy_m: accuracyM,
  });
  return !error && data === true;
}
