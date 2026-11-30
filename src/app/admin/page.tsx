import { notFound } from "next/navigation";
import ReportRow, { type ReportItem } from "@/components/ReportRow";
import { getUser } from "@/lib/auth";
import { pickName } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Names = Record<string, string>;

export default async function AdminPage() {
  const user = await getUser();
  if (!user?.isAdmin) notFound();
  // every read runs in the admin's own session; row level security lets admins see all of it
  const supabase = await createClient();
  const { data: reports, error } = await supabase
    .from("reports")
    .select("id, created_at, reason, target_type, target_id, reporter:profiles!reporter_id(handle)")
    .is("resolved_at", null)
    .order("created_at", { ascending: false });
  const list = reports ?? [];
  const ids = (t: string) => [...new Set(list.filter((r) => r.target_type === t).map((r) => r.target_id as string))];
  const [pieces, places] = await Promise.all([
    supabase
      .from("pieces")
      .select("id, original_text, hidden, place:places(names), author:profiles!author_id(handle)")
      .in("id", ids("piece")),
    supabase.from("places").select("id, names, source, hidden").in("id", ids("place")),
  ]);
  const pieceById = new Map((pieces.data ?? []).map((p) => [p.id as string, p]));
  const placeById = new Map((places.data ?? []).map((p) => [p.id as string, p]));
  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

  const items: ReportItem[] = list.map((r) => {
    const type = r.target_type as "piece" | "place";
    const id = r.target_id as string;
    let content: ReportItem["content"] = null;
    if (type === "piece") {
      const p = pieceById.get(id);
      if (p) {
        content = {
          kind: "piece",
          place: pickName((one(p.place as { names: Names } | { names: Names }[] | null)?.names ?? {}) as Names, "en"),
          text: p.original_text as string,
          author: one(p.author as { handle: string | null } | { handle: string | null }[] | null)?.handle ?? "",
          hidden: p.hidden as boolean,
        };
      }
    } else {
      const p = placeById.get(id);
      if (p) content = { kind: "place", name: pickName(p.names as Names, "en"), source: p.source as string, hidden: p.hidden as boolean };
    }
    return {
      id: r.id as string,
      createdAt: r.created_at as string,
      reporter: one(r.reporter as { handle: string | null } | { handle: string | null }[] | null)?.handle ?? "",
      reason: r.reason as string,
      targetType: type,
      targetId: id,
      content,
    };
  });

  return (
    <main className="p-3 space-y-3">
      <h1 className="text-xl font-semibold">Reports</h1>
      {(error || pieces.error || places.error) && <p className="text-sm">Couldn&apos;t load this.</p>}
      {items.length === 0 && !error && <p className="text-gray-600">No open reports.</p>}
      <ul className="space-y-3">
        {items.map((item) => (
          <ReportRow key={item.id} item={item} />
        ))}
      </ul>
    </main>
  );
}
