import { cookies } from "next/headers";
import { isLang, LANG_COOKIE, type Lang } from "./lang";

export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : "en";
}
