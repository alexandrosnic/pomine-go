// Only same-site relative paths are allowed as a post-sign-in destination; anything else becomes "/".
export function safeNext(next: string | null | undefined): string {
  if (typeof next !== "string") return "/";
  if (!next.startsWith("/") || next.startsWith("//")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  return next;
}
