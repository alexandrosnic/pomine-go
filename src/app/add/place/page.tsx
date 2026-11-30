import Link from "next/link";
import PlaceForm from "@/components/PlaceForm";
import { requireUser } from "@/lib/auth";

export default async function AddPlacePage() {
  await requireUser("/add/place");
  return (
    <main className="p-3 space-y-3">
      <Link href="/" className="text-sm underline">
        Back to map
      </Link>
      <h1 className="text-xl font-semibold">Add a place</h1>
      <PlaceForm />
    </main>
  );
}
