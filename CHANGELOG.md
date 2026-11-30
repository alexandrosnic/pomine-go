# Changelog

## Task 1: Project skeleton (2026-11-30)
- Scaffolded Next.js (TypeScript, App Router, src dir, ESLint, Tailwind) in the project root.
- Added `@supabase/supabase-js`, `@supabase/ssr`, `maplibre-gl`; dev deps `vitest`, `@playwright/test`, `supabase`.
- Added `supabase/config.jsonc` (written by Supabase CLI 3.4.0, which no longer emits `config.toml`).
- Added npm scripts `test`, `test:db`, `test:e2e`, `db:reset`; `vitest.config.ts`, `playwright.config.ts` (Pixel 7 profile, `GENERATION_PROVIDER=fake`).
- Added PWA manifest linked from the root layout (no service worker), minimal home page with `<main>`, smoke tests, `.env.example`.

## Task 2: Schema and access rules (2026-11-30)
- Added `supabase/migrations/0001_schema.sql`: PostGIS, tables (profiles, cities, places, pieces, piece_renditions, ratings, visits, reports), `auth.users` -> `profiles` trigger, `is_admin()` security-definer helper, column-level grants plus RLS policies, public `audio` bucket.
- Added `supabase/seed.sql`: `nicosia` city (8 km buffer) and `guide` house profile (login-less `auth.users` row).
- Added `tests/db/helpers.ts` (`asAnon`, `asUser`, `asAdmin`, `asService`, `userId`, `resetDb`), `tests/db/setup.ts` (loads `.env.local`), `tests/db/rls.test.ts`; Vitest runs files serially.

## Task 3: Nearby, ranking and scoring functions (2026-11-30)
- Added `supabase/migrations/0002_functions.sql`: `places_nearby`, `places_in_bounds`, `pieces_for_place`, `contributor_scores`, `rate_piece`, `record_visit` and the `piece_stats` view. Read functions are security definer and filter hidden places and pieces themselves; execute is revoked from public, anon and authenticated and granted explicitly (`rate_piece`, `record_visit` to authenticated only).
- Added `tests/db/nearby.test.ts` and `tests/db/ranking.test.ts`.
