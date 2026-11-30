import Walk from "@/components/Walk";
import { getUser } from "@/lib/auth";

export default async function Home() {
  const user = await getUser();
  return (
    <main>
      <Walk signedIn={!!user} userHandle={user?.handle ?? null} />
    </main>
  );
}
