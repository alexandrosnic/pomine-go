"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

const NOTICES: Record<string, string> = { "account-deleted": "Your account was deleted." };

// Shows a one-time message named by `?notice=` in the URL, then removes the parameter so a reload does not repeat it.
export default function Notice() {
  const router = useRouter();
  const key = useSearchParams().get("notice");
  const [text] = useState(() => (key ? (NOTICES[key] ?? null) : null));
  useEffect(() => {
    if (key) router.replace("/");
  }, [key, router]);
  if (!text) return null;
  return (
    <p role="status" className="mx-2 rounded bg-green-100 p-2 text-sm text-green-900">
      {text}
    </p>
  );
}
