import Walk from "@/components/Walk";
import { Suspense } from "react";
import Notice from "@/components/Notice";
import { getUser } from "@/lib/auth";

export default async function Home() {
  const user = await getUser();
  return (
    <main>
      <Suspense>
        <Notice />
      </Suspense>
      <Walk signedIn={!!user} userHandle={user?.handle ?? null} />
    </main>
  );
}
