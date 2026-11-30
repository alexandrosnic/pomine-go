import Link from "next/link";
import { notFound } from "next/navigation";
import PieceForm from "@/components/PieceForm";
import { requireUser } from "@/lib/auth";
import { pickName } from "@/lib/lang";
import { getLang } from "@/lib/lang.server";
import { createClient } from "@/lib/supabase/server";

export default async function AddPiecePage({ params, searchParams }: PageProps<"/add/piece/[placeId]">) {
  const { placeId } = await params;
  const { edit } = await searchParams;
  const editId = typeof edit === "string" ? edit : undefined;
  const user = await requireUser(`/add/piece/${placeId}${editId ? `?edit=${encodeURIComponent(editId)}` : ""}`);
  const lang = await getLang();
  const supabase = await createClient();
  const { data: place } = await supabase.from("places").select("id, names").eq("id", placeId).eq("hidden", false).maybeSingle();
  if (!place) notFound();

  let existing: { pieceId: string; text: string; lang: string } | undefined;
  if (editId) {
    const { data: piece } = await supabase
      .from("pieces")
      .select("id, author_id, original_text, original_lang")
      .eq("id", editId)
      .eq("place_id", placeId)
      .maybeSingle();
    if (!piece || piece.author_id !== user.id) notFound();
    existing = { pieceId: piece.id, text: piece.original_text, lang: piece.original_lang };
  }

  return (
    <main className="p-3 space-y-3">
      <Link href={`/place/${placeId}`} className="text-sm underline">
        Back
      </Link>
      <h1 className="text-xl font-semibold">{pickName(place.names as Record<string, string>, lang)}</h1>
      <h2 className="font-medium">{existing ? "Edit your piece" : "Add your piece"}</h2>
      <PieceForm placeId={placeId} readerLang={lang} edit={existing} />
    </main>
  );
}
