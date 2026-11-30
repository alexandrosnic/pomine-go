import { requireUser } from "@/lib/auth";

export default async function AddPlacePage() {
  await requireUser("/add/place");
  return (
    <main className="p-4">
      <h1 className="text-xl font-semibold">Add a place</h1>
    </main>
  );
}
