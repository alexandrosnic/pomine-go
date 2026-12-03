import Link from "next/link";
import { notFound } from "next/navigation";
import { PieceAttribution, PlaceAttribution } from "@/components/Attribution";
import PieceActions from "@/components/PieceActions";
import { Listen } from "@/components/PlaceCard";
import ReportButton from "@/components/ReportButton";
import { PieceRatingHere } from "@/components/Stars";
import { getUser } from "@/lib/auth";
import { getLang } from "@/lib/lang.server";
import { pickName } from "@/lib/lang";
import { createClient } from "@/lib/supabase/server";
import type { Piece } from "@/lib/types";

export default async function PlacePage({ params }: PageProps<"/place/[id]">) {
  const { id } = await params;
  const lang = await getLang();
  const user = await getUser();
  const supabase = await createClient();
  const { data: place } = await supabase
    .from("places")
    .select("id, names, source")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  if (!place) notFound();
  const { data, error } = await supabase.rpc("pieces_for_place", { p_place_id: id, p_lang: lang });
  const pieces = (data ?? []) as Piece[];
  // the signed-in reader's own ratings of the listed pieces, in one query
  const own = new Map<string, { stars: number; on_site: boolean }>();
  if (user && pieces.length) {
    const { data: mine } = await supabase
      .from("ratings")
      .select("piece_id, stars, on_site")
      .eq("user_id", user.id)
      .in("piece_id", pieces.map((p) => p.id));
    (mine ?? []).forEach((r) => own.set(r.piece_id as string, { stars: r.stars as number, on_site: r.on_site as boolean }));
  }
  return (
    <main className="p-3 space-y-3">
      <Link href="/" className="text-sm underline">
        Back to map
      </Link>
      <h1 className="text-xl font-semibold">{pickName(place.names as Record<string, string>, lang)}</h1>
      <PlaceAttribution source={place.source as string} />
      {error && <p className="text-sm">Couldn&apos;t load this.</p>}
      <ul className="space-y-4">
        {pieces.map((p) => (
          <li key={p.id} data-testid="piece" className="space-y-1">
            <PieceRatingHere
              pieceId={p.id}
              quality={p.quality}
              ratingCount={p.rating_count}
              own={own.get(p.id)}
              isAuthor={!!user && user.handle === p.author_handle}
              returnTo={`/place/${id}`}
            />
            <p className="whitespace-pre-line">{p.text}</p>
            <PieceAttribution url={p.attribution_url} />
            <div className="flex flex-wrap items-baseline gap-3 text-sm text-gray-600">
              <span>
                {p.is_house ? `@${p.author_handle}` : <Link href={`/u/${p.author_handle}`} className="underline">@{p.author_handle}</Link>}
              </span>
              {!(user && user.handle === p.author_handle) && <ReportButton targetType="piece" targetId={p.id} />}
            </div>
            <Listen piece={p} />
            {user && (user.handle === p.author_handle || user.isAdmin) && (
              <PieceActions
                pieceId={p.id}
                placeId={id}
                isAuthor={user.handle === p.author_handle}
                audioMissing={!p.audio_path}
              />
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-baseline gap-3">
        <Link href={`/add/piece/${id}`} className="underline text-sm">
          Add your own piece
        </Link>
        <ReportButton targetType="place" targetId={id} />
      </div>
    </main>
  );
}
