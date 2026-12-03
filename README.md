# Location Stories

A mobile web app where people read, listen to and write short pieces about the places near them. Pieces are shown in Greek, English and Turkish, with spoken audio, and the app starts with the walled city of Nicosia.

## Prerequisites

- Node 22
- Docker, for the local Supabase stack

## Local setup

```bash
npm install
npx supabase start          # starts the local database, auth, storage and a test inbox
npx supabase status         # prints the local URL and keys for .env.local
cp .env.example .env.local  # then fill in the values from the status output
npm run dev                 # http://localhost:3000
```

Local sign-in emails arrive in the Mailpit inbox at http://127.0.0.1:54324.

## Tests

```bash
npm test               # unit tests
npm run db:reset       # rebuild the local database from the migrations
npm run test:db        # database tests (needs the local Supabase running)
npm run test:e2e       # Playwright end-to-end tests (starts the dev server itself)
npm run lint
npm run build
```

The e2e tests share one local database, run one at a time and use `GENERATION_PROVIDER=fake`.

## Environment variables

| Variable | What it is |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL of the Supabase project. Public. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The project's anon (publishable) key. Public. |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key. Server only, bypasses row-level security. Never commit it or expose it to the browser. |
| `GOOGLE_API_KEY` | Google Cloud API key for Translation and Text-to-Speech. Server only. Needed when `GENERATION_PROVIDER=google`. |
| `GENERATION_PROVIDER` | `fake` or `google`. Required in production. |

## Generation providers

- `fake` generates placeholder translations and silent audio. Use it for local work and tests. It is the default outside production.
- `google` uses Google Cloud Translation and Text-to-Speech. Production must set `GENERATION_PROVIDER=google` and `GOOGLE_API_KEY`.

To hear real audio once the key is set, run `npx tsx --env-file=.env.local scripts/try-generation.ts` and play the three MP3 files it writes.

## Seeding the walled city

```bash
npm run seed:nicosia -- --dry-run      # prints what would be imported, writes nothing
npm run seed:nicosia                   # the real run
```

The seed imports places from OpenStreetMap and adds a Wikipedia starter piece, with its article link, under the house account `guide`. Options:

- `--yes` is required for any database that is not on localhost. The script prints the database host first.
- `--geojson <file>` also writes the places as GeoJSON, so you can open the file on a map to check coverage.
- `--no-pieces` imports places only.

Re-running is safe: existing places and pieces are not duplicated, gaps are filled, and anything an admin hid stays hidden.

## Making an account an admin

Run this in the Supabase SQL editor, or against the local database:

```sql
update profiles set is_admin = true where handle = '...';
```

The person must have signed in and chosen their handle first.

## Going live (owner checklist)

1. Create the Supabase project.
2. Link and push the schema: `npx supabase link`, then `npx supabase db push`.
3. Create the hosting project and connect the repository.
4. Create a Google Cloud API key restricted to the Cloud Translation API and the Cloud Text-to-Speech API.
5. Set the environment variables at the hosting provider, including `GENERATION_PROVIDER=google`.
6. Deploy and note the production URL.
7. In the hosted Supabase project's Authentication settings, set the Site URL to the production URL and add it to the redirect allow-list.
8. Set the hosted magic-link email template to match `supabase/templates/magic_link.html`: a link made from the redirect URL plus the token hash, pointing at `/auth/callback`.
9. Run `npx tsx --env-file=.env.local scripts/try-generation.ts` once and listen to the three files. It needs the production `GOOGLE_API_KEY` in the environment (the local `.env.local` has none), for example by putting it in `.env.local` for this run only.
10. Seed production: `npm run seed:nicosia -- --dry-run`, then `npm run seed:nicosia -- --yes` with the production values in the environment.
11. Mark your own account as admin (see above).
12. Replace the `[owner to add contact address]` and `[owner to confirm region]` placeholders in `src/app/terms/page.tsx` and `src/app/privacy/page.tsx`, and remove the "Draft, pending owner review" line once you approve the texts.
13. Check on a phone over HTTPS: allow location, confirm a nearby place and its audio play in each of the three languages, post one piece by dictation and rate another. Record the result in `CHANGELOG.md`.

## Known limits

- Location works only while the app is open.
- Automatic audio needs one tap on "Walk mode" first.
- Dictation depends on the browser.
