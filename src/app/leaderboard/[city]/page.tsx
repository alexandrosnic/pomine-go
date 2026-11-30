import Link from "next/link";
import { notFound } from "next/navigation";
import { getLang } from "@/lib/lang.server";
import { pickName } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";

type Row = { user_id: string; handle: string; score: number; piece_count: number };

export default async function LeaderboardPage({ params }: PageProps<"/leaderboard/[city]">) {
  const { city } = await params;
  const lang = await getLang();
  const supabase = await createClient();
  const { data: c } = await supabase.from("cities").select("slug, name").eq("slug", city).maybeSingle();
  if (!c) notFound();
  const { data, error } = await supabase.rpc("contributor_scores", { p_city_slug: c.slug });
  const rows = ((data ?? []) as Row[]).slice(0, 100);
  return (
    <main className="p-3 space-y-3">
      <h1 className="text-xl font-semibold">Top contributors in {pickName(c.name as Record<string, string>, lang)}</h1>
      {error && <p className="text-sm">Couldn&apos;t load this.</p>}
      {!error && rows.length === 0 && <p className="text-gray-600">No contributors yet.</p>}
      <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.user_id} data-testid="board-row" className="flex items-baseline gap-3">
            <span data-testid="rank" className="w-8 text-right text-gray-600">
              {i + 1}
            </span>
            <Link href={`/u/${r.handle}`} className="font-medium underline">
              @{r.handle}
            </Link>
            <span data-testid="row-score" className="ml-auto">
              {r.score}
            </span>
            <span data-testid="row-pieces" className="text-sm text-gray-600">
              {r.piece_count} {r.piece_count === 1 ? "piece" : "pieces"}
            </span>
          </li>
        ))}
      </ol>
    </main>
  );
}
