"use client";
import { useRouter } from "next/navigation";
import { LANGS } from "@/lib/lang";
import { useLang } from "@/lib/useLang";

export default function LanguagePicker() {
  const [lang, setLang] = useLang();
  const router = useRouter();
  return (
    <div className="flex gap-1" role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => {
            setLang(l);
            router.refresh();
          }}
          className={`rounded px-2 py-1 text-sm font-medium ${lang === l ? "bg-black text-white" : "bg-gray-200"}`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
