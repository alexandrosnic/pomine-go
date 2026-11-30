"use client";
import { useSyncExternalStore } from "react";
import { detectDefaultLang, isLang, LANG_COOKIE, type Lang } from "./lang";

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function snapshot(): Lang {
  const m = document.cookie.match(new RegExp(`(?:^|; )${LANG_COOKIE}=([^;]*)`));
  return m && isLang(m[1]) ? m[1] : detectDefaultLang(navigator.language);
}

export function useLang(): [Lang, (l: Lang) => void] {
  const lang = useSyncExternalStore(subscribe, snapshot, () => "en" as Lang);
  const set = (l: Lang) => {
    document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
    listeners.forEach((cb) => cb());
  };
  return [lang, set];
}
