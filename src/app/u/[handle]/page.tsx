import Link from "next/link";
import { notFound } from "next/navigation";
import DeleteAccount from "@/components/DeleteAccount";
import { getUser } from "@/lib/auth";
import { getLang } from "@/lib/lang.server";
import { pickName } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";

type Summary = { handle: string; score: number; piece_count: number; places_covered: number; places_visited: number };
type ProfilePiece = {
  piece_id: string;
  place_id: string;
  place_names: Record<string, string>;
  text: string;
  quality: number | string;
  rating_count: number;
};

export default async function ProfilePage({ params }: PageProps<"/u/[handle]">) {
  const { handle } = await params;
  const lang = await getLang();
  const supabase = await createClient();
  const viewer = await getUser();
  const { data } = await supabase.rpc("profile_summary", { p_handle: handle });
  const summary = (data as Summary[] | null)?.[0];
  if (!summary) notFound();
  const { data: pieceData, error } = await supabase.rpc("profile_pieces", { p_handle: handle, p_lang: lang });
  const pieces = (pieceData ?? []) as ProfilePiece[];
  const stats = [
    ["score", "Score", summary.score],
    ["pieces", "Pieces", summary.piece_count],
    ["covered", "Places covered", summary.places_covered],
    ["visited", "Places visited", summary.places_visited],
  ] as const;
  return (
    <main className="p-3 space-y-3">
      <h1 className="text-xl font-semibold">@{summary.handle}</h1>
      <dl className="grid grid-cols-2 gap-2">
        {stats.map(([key, label, value]) => (
          <div key={key} className="rounded border border-gray-300 p-2">
            <dt className="text-sm text-gray-600">{label}</dt>
            <dd data-testid={`stat-${key}`} className="text-lg font-semibold">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {error && <p className="text-sm">Couldn&apos;t load this.</p>}
      <ul className="space-y-3">
        {pieces.map((p) => (
          <li key={p.piece_id} data-testid="profile-piece" className="space-y-1">
            <Link href={`/place/${p.place_id}`} className="font-medium underline">
              {pickName(p.place_names, lang)}
            </Link>
            <p className="whitespace-pre-line">{Array.from(p.text).slice(0, 160).join("")}</p>
            <p className="text-sm text-amber-600">{`${Number(p.quality).toFixed(1)} (${p.rating_count})`}</p>
          </li>
        ))}
      </ul>
      {viewer && viewer.handle === summary.handle && <DeleteAccount handle={summary.handle} />}
    </main>
  );
}
