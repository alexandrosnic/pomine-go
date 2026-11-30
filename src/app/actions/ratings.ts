"use server";

import { getUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type RateResult = { ok: true } | { ok: false; error: "own_piece" | "signed_out" | "failed" };

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// The database decides whether a rating was given on site; the fix is only passed along.
export async function ratePiece(
  pieceId: string,
  stars: 1 | 2 | 3 | 4 | 5,
  fix?: { lat: number; lng: number; accuracyM: number },
): Promise<RateResult> {
  if (!(await getUser())) return { ok: false, error: "signed_out" };
  if (typeof pieceId !== "string" || !Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { ok: false, error: "failed" };
  }
  if (fix && !(finite(fix.lat) && finite(fix.lng) && finite(fix.accuracyM))) return { ok: false, error: "failed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("rate_piece", {
    p_piece_id: pieceId,
    p_stars: stars,
    p_lat: fix?.lat ?? null,
    p_lng: fix?.lng ?? null,
    p_accuracy_m: fix?.accuracyM ?? null,
  });
  if (!error) return { ok: true };
  return { ok: false, error: error.message.includes("own_piece") ? "own_piece" : "failed" };
}
