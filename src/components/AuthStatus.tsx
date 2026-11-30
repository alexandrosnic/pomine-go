import Link from "next/link";
import { signOut } from "@/app/actions/profile";
import { getUser } from "@/lib/auth";

export default async function AuthStatus() {
  const user = await getUser();
  if (!user) {
    return <Link href="/auth/sign-in" className="rounded bg-gray-200 px-2 py-1 text-sm font-medium">Sign in</Link>;
  }
  return (
    <div className="flex items-center gap-2 text-sm">
      {user.handle ? (
        <Link data-testid="auth-handle" href={`/u/${user.handle}`} className="font-medium underline">{user.handle}</Link>
      ) : (
        <span data-testid="auth-handle" className="font-medium">{user.handle}</span>
      )}
      {user.isAdmin && <Link href="/admin" className="underline">Admin</Link>}
      <form action={signOut}>
        <button type="submit" className="rounded bg-gray-200 px-2 py-1 font-medium">Sign out</button>
      </form>
    </div>
  );
}
