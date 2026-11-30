"use server";

import { requireUser } from "@/lib/auth";
import { getGenerationDeps } from "@/lib/generation/deps";
import { generateRenditions } from "@/lib/generation/renditions";
import { LANGS, type Lang } from "@/lib/lang";
import { validatePieceText } from "@/lib/pieces/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type Renditions = Array<{ lang: Lang; text: boolean; audio: boolean }>;
export type PieceResult = { ok: true; pieceId: string; renditions: Renditions } | { ok: false; error: string };

const SAVE_FAILED = "Couldn't save. Try again.";
const MAX_RECORDING_BYTES = 5 * 1024 * 1024;

const MESSAGES: Record<string, string> = {
  too_short: "Write at least 80 characters.",
  too_long: "Keep it under 1200 characters.",
  rate_limited: "You've added 10 pieces today. Come back tomorrow.",
};
const TOO_MANY_CHANGES = "You've made a lot of changes today. Try again tomorrow.";

function rpcMessage(error: { message: string }, rateLimited = MESSAGES.rate_limited): string {
  if (error.message.includes("rate_limited")) return rateLimited;
  const code = Object.keys(MESSAGES).find((c) => error.message.includes(c));
  return code ? MESSAGES[code] : SAVE_FAILED;
}

// A generation failure never undoes the save: report "nothing ready" instead.
async function generate(piece: { id: string; text: string; lang: string }, only?: Lang[]): Promise<Renditions> {
  try {
    return await generateRenditions(piece, getGenerationDeps(), only);
  } catch (e) {
    console.error("generation failed for piece", piece.id, e instanceof Error ? e.message : "error");
    return [];
  }
}

async function removeAudio(pieceId: string, opts: { own: boolean }) {
  const storage = createAdminClient().storage.from("audio");
  const { data } = await storage.list(`gen/${pieceId}`);
  const paths = (data ?? []).map((f) => `gen/${pieceId}/${f.name}`);
  if (opts.own) paths.push(`own/${pieceId}`);
  if (paths.length) await storage.remove(paths);
}

export async function postPiece(placeId: string, text: string, lang: string): Promise<PieceResult> {
  await requireUser(`/add/piece/${encodeURIComponent(String(placeId))}`);
  const v = validatePieceText(text);
  if (!v.ok) return { ok: false, error: MESSAGES[v.error] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_piece", { p_place_id: placeId, p_text: v.text, p_lang: lang });
  if (error || typeof data !== "string") return { ok: false, error: error ? rpcMessage(error) : SAVE_FAILED };
  const renditions = await generate({ id: data, text: v.text, lang });
  return { ok: true, pieceId: data, renditions };
}

export async function editPiece(pieceId: string, text: string, lang: string): Promise<PieceResult> {
  await requireUser("/");
  const v = validatePieceText(text);
  if (!v.ok) return { ok: false, error: MESSAGES[v.error] };
  const supabase = await createClient();
  // the function checks that the caller is the author
  const { error } = await supabase.rpc("update_piece", { p_piece_id: pieceId, p_text: v.text, p_lang: lang });
  if (error) return { ok: false, error: rpcMessage(error, TOO_MANY_CHANGES) };
  const admin = createAdminClient();
  await admin.from("piece_renditions").delete().eq("piece_id", pieceId);
  // the update cleared own_audio_path; remove the object too
  await admin.storage.from("audio").remove([`own/${pieceId}`]);
  const renditions = await generate({ id: pieceId, text: v.text, lang });
  return { ok: true, pieceId, renditions };
}

export async function deletePiece(pieceId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireUser("/");
  const supabase = await createClient();
  // row level security lets only the author delete; no row back means nothing was deleted
  const { data, error } = await supabase.from("pieces").delete().eq("id", pieceId).select("id");
  if (error || !data?.length) return { ok: false, error: "Couldn't delete. Try again." };
  try {
    await removeAudio(pieceId, { own: true });
  } catch (e) {
    console.error("audio cleanup failed for piece", pieceId, e instanceof Error ? e.message : "error");
  }
  return { ok: true };
}

export async function retryRenditions(
  pieceId: string,
): Promise<{ ok: true; renditions: Renditions } | { ok: false; error: string }> {
  await requireUser("/");
  const supabase = await createClient();
  // author or admin, and counted against the daily cap on edits and retries
  const claim = await supabase.rpc("claim_retry", { p_piece_id: pieceId });
  if (claim.error) {
    return { ok: false, error: claim.error.message.includes("rate_limited") ? TOO_MANY_CHANGES : SAVE_FAILED };
  }
  const { data: piece } = await supabase
    .from("pieces")
    .select("id, original_text, original_lang")
    .eq("id", pieceId)
    .maybeSingle();
  if (!piece) return { ok: false, error: SAVE_FAILED };
  const { data: rows } = await supabase.from("piece_renditions").select("lang, audio_path").eq("piece_id", pieceId);
  const have = new Map((rows ?? []).map((r) => [r.lang as string, !!r.audio_path]));
  const missing = LANGS.filter((l) => !have.get(l));
  const done = LANGS.filter((l) => have.get(l)).map((lang) => ({ lang, text: true, audio: true }));
  if (!missing.length) return { ok: true, renditions: done };
  const fresh = await generate({ id: piece.id, text: piece.original_text, lang: piece.original_lang }, missing);
  return { ok: true, renditions: [...done, ...fresh] };
}

export async function saveOwnRecording(
  pieceId: string,
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser("/");
  const file = formData.get("audio");
  if (!(file instanceof File) || !file.type.startsWith("audio/") || file.size === 0 || file.size > MAX_RECORDING_BYTES) {
    return { ok: false, error: "Couldn't save the recording. Try again." };
  }
  const supabase = await createClient();
  const { data: piece } = await supabase.from("pieces").select("id, author_id").eq("id", pieceId).maybeSingle();
  if (!piece || piece.author_id !== user.id) return { ok: false, error: "Couldn't save the recording. Try again." };

  const admin = createAdminClient();
  const path = `own/${pieceId}`;
  const up = await admin.storage.from("audio").upload(path, file, {
    contentType: file.type.split(";")[0],
    upsert: true,
  });
  if (up.error) return { ok: false, error: "Couldn't save the recording. Try again." };
  const { error } = await admin.from("pieces").update({ own_audio_path: path }).eq("id", pieceId);
  if (error) return { ok: false, error: "Couldn't save the recording. Try again." };
  return { ok: true };
}
