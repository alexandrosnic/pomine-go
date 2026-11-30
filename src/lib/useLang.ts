"use client";
import { useEffect, useSyncExternalStore } from "react";
import { detectDefaultLang, isLang, LANG_COOKIE, type Lang } from "./lang";

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function cookieLang(): Lang | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${LANG_COOKIE}=([^;]*)`));
  return m && isLang(m[1]) ? m[1] : null;
}

function writeCookie(l: Lang) {
  document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
}

function snapshot(): Lang {
  return cookieLang() ?? detectDefaultLang(navigator.language);
}

export function useLang(): [Lang, (l: Lang) => void] {
  const lang = useSyncExternalStore(subscribe, snapshot, () => "en" as Lang);
  // persist the detected language so server-rendered pages match the client
  useEffect(() => {
    if (!cookieLang()) writeCookie(detectDefaultLang(navigator.language));
  }, []);
  const set = (l: Lang) => {
    writeCookie(l);
    listeners.forEach((cb) => cb());
  };
  return [lang, set];
}
