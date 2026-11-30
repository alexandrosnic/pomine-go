# Changelog

## Task 1: Project skeleton (2026-11-30)
- Scaffolded Next.js (TypeScript, App Router, src dir, ESLint, Tailwind) in the project root.
- Added `@supabase/supabase-js`, `@supabase/ssr`, `maplibre-gl`; dev deps `vitest`, `@playwright/test`, `supabase`.
- Added `supabase/config.jsonc` (written by Supabase CLI 3.4.0, which no longer emits `config.toml`).
- Added npm scripts `test`, `test:db`, `test:e2e`, `db:reset`; `vitest.config.ts`, `playwright.config.ts` (Pixel 7 profile, `GENERATION_PROVIDER=fake`).
- Added PWA manifest linked from the root layout (no service worker), minimal home page with `<main>`, smoke tests, `.env.example`.
