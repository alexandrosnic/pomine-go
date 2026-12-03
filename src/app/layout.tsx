import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Link from "next/link";
import LanguagePicker from "@/components/LanguagePicker";
import AuthStatus from "@/components/AuthStatus";
import { getLang } from "@/lib/lang.server";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Location Stories",
  description: "Stories tied to the places around you",
  manifest: "/manifest.webmanifest",
  icons: { apple: "/icon-192.png" },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const lang = await getLang();
  return (
    <html
      lang={lang}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col"><header className="flex items-center justify-end gap-3 p-2">
          <Link href="/leaderboard/nicosia" className="text-sm underline">Leaderboard</Link>
          <AuthStatus />
          <LanguagePicker />
        </header>
        {children}
        <footer className="mt-auto space-y-1 p-3 text-center text-sm text-gray-600">
          <nav className="flex justify-center gap-4">
            <Link href="/terms" className="underline">Terms</Link>
            <Link href="/privacy" className="underline">Privacy</Link>
          </nav>
          <p>Map data © OpenStreetMap contributors</p>
        </footer>
      </body>
    </html>
  );
}
