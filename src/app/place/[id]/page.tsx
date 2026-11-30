import Link from "next/link";
import { notFound } from "next/navigation";
import PieceActions from "@/components/PieceActions";
import { Listen, Stars } from "@/components/PlaceCard";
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
    .select("id, names")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  if (!place) notFound();
  const { data, error } = await supabase.rpc("pieces_for_place", { p_place_id: id, p_lang: lang });
  const pieces = (data ?? []) as Piece[];
  return (
    <main className="p-3 space-y-3">
      <Link href="/" className="text-sm underline">
        Back to map
      </Link>
      <h1 className="text-xl font-semibold">{pickName(place.names as Record<string, string>, lang)}</h1>
      {error && <p className="text-sm">Couldn&apos;t load this.</p>}
      <ul className="space-y-4">
        {pieces.map((p) => (
          <li key={p.id} data-testid="piece" className="space-y-1">
            <Stars piece={p} />
            <p className="whitespace-pre-line">{p.text}</p>
            <p className="text-sm text-gray-600">@{p.author_handle}</p>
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
      <Link href={`/add/piece/${id}`} className="underline text-sm">
        Add your own piece
      </Link>
    </main>
  );
}
