"use server";

import { getUser, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

type Target = "piece" | "place";
const isTarget = (v: unknown): v is Target => v === "piece" || v === "place";

export type ReportResult = { ok: boolean; error?: string };

// Signed out returns { ok: false } with no error: the caller sends the visitor to sign in.
export async function report(targetType: Target, targetId: string, reason: string): Promise<ReportResult> {
  if (!(await getUser())) return { ok: false };
  if (!isTarget(targetType) || typeof targetId !== "string" || typeof reason !== "string") return { ok: false, error: "failed" };
  const supabase = await createClient();
  // a repeat of an open report is accepted by the function without a second row
  const { error } = await supabase.rpc("report_content", { p_target_type: targetType, p_target_id: targetId, p_reason: reason });
  if (!error) return { ok: true };
  return { ok: false, error: error.message.includes("rate_limited") ? "rate_limited" : "failed" };
}

// Admin only. The update runs in the admin's own session, so row level security checks again.
export async function setHidden(targetType: Target, targetId: string, hidden: boolean): Promise<ReportResult> {
  const user = await requireUser("/admin");
  if (!user.isAdmin) return { ok: false };
  if (!isTarget(targetType) || typeof targetId !== "string" || typeof hidden !== "boolean") return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(targetType === "piece" ? "pieces" : "places")
    .update({ hidden })
    .eq("id", targetId)
    .select("id");
  return { ok: !error && !!data?.length };
}

export async function resolveReport(reportId: string): Promise<ReportResult> {
  const user = await requireUser("/admin");
  if (!user.isAdmin) return { ok: false };
  if (typeof reportId !== "string") return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reports")
    .update({ resolved_at: new Date().toISOString() })
    .eq("id", reportId)
    .is("resolved_at", null)
    .select("id");
  return { ok: !error && !!data?.length };
}
