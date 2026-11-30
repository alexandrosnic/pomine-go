# Location stories app: design

Date: 2026-11-30
Working name: pomine-go (folder name only; the product name is undecided)
Status: awaiting approval

## Intent

A location game for real-world knowledge. The phone knows where you are and offers
short pieces, as text or audio, about what is around you. Walking through old
Nicosia, you can read or listen to a piece about the Venetian walls.

The pieces are written by the app's own users. They contribute because it is fun,
and they earn a rating from how their pieces are received. Over time this builds a
large, user-made database of history, fun facts and landmarks.

This is a product with a community, not a personal prototype. The contribution
side (adding, rating, reputation) is as much the product as the listening side.

## Goals

- Someone standing in old Nicosia opens the app and, within a few seconds, is
  reading or listening to a piece about something within walking distance.
- Adding a piece takes about a minute, from anywhere, by typing or dictating.
- Every piece can be both read and listened to, in the listener's language.
- Contributors can see their standing: a score, their pieces, a city leaderboard.
- The map is not empty on day one in the launch area (old Nicosia).

## Non-goals (first version)

- Native iOS/Android apps.
- Alerts while the phone is locked or in a pocket.
- Payments, subscriptions, ads.
- Following, messaging or commenting between users.
- A pre-approval queue for new pieces.
- Launch coverage beyond old Nicosia. The app works anywhere; only seeding is local.

## Anti-goals

- Rewarding volume over quality. A contributor's score must come from how their
  pieces are rated, never from how many they post.
- A wiki with a map. Being at the place has to feel better than browsing from home.
- Friction before fun. Listening must not require an account.

## Decisions made by the owner

- Product with a community; starts as a mobile web app.
- Lives in its own folder under `~/projects/`.
- Contributors are ordinary users, motivated by fun and ratings.
- Pieces can be added from anywhere, not only at the place.
- Listening is more fun at the place (see "Being there" for how this is rewarded).
- Text first. Audio is generated from the text. Authors can write by dictating.
- Build approach: option 1 below.
- Starter pieces for seeded landmarks are generated from Wikipedia.
- The launch area is the whole walled city of Nicosia, both sides of the Green Line.

## Approaches considered

1. **Web app on a managed backend (chosen).** Next.js web app, installable to the
   home screen, on Supabase (Postgres with PostGIS, sign-in, file storage), with
   MapLibre on OpenStreetMap data. Fastest route to real users, almost nothing to
   operate, cheap while small. Costs: dependence on Supabase and a host, and a
   native app later needs a second front end (the backend carries over).
2. **Own backend.** FastAPI or Django with Postgres on a rented machine. Full
   control and cheapest at scale, but sign-in, storage, deploys and backups all
   become work before any feature ships. No gain for a first version.
3. **One codebase for web and native.** Expo (React Native) with web output on the
   same managed backend. No rewrite when native is wanted, but its web output is
   the weaker one, especially for maps, and web is where this starts.

Chosen: 1. The open risk is whether people enjoy contributing, not the technology.
Option 1 answers that soonest and keeps the data in a standard database.

## How it works

The items below marked (proposal) were proposed by the assistant and accepted by
the owner without change ("nothing missing").

### Places

- A place is a point on the map with a name. (proposal)
- The launch area is seeded once from OpenStreetMap and Wikipedia/Wikidata with
  known landmarks in the whole walled city of Nicosia, north and south of the
  Green Line.
- Each seeded landmark that has a Wikipedia article gets one short starter piece
  written from that article, posted under a clearly labelled house account (for
  example "Guide"). The house account never appears on leaderboards and earns no
  score. Starter pieces carry Wikipedia attribution and a link to the article, and
  are translated and voiced like any other piece. A user's piece outranks the
  starter piece once it has ratings. Seeded landmarks without an article show
  "be the first to add a piece".
- Any signed-in user can add a new place by dropping a pin and naming it. (proposal)

### Pieces

- A piece is a short text about one place, by one author, in one original language.
- A place can have many pieces. The best-rated plays first; the rest are reachable
  ("3 more"). (proposal)
- Writing: a text box with a mic button for dictation, using the browser's built-in
  speech recognition; where a browser lacks it, the keyboard's own mic is the
  fallback. The author edits the text before posting.
- An author can optionally replace the generated audio with their own recording
  for the original language. (proposal)

### Audio and languages

- Launch languages: Greek, English, Turkish. (proposal)
- The listener picks a language. A piece is translated and voiced in that language
  the first time anyone asks for it, then stored. Cost is paid once per piece per
  language, not per listen.
- Translated text is shown marked as translated, with the original available.

### Being there

- Anyone can browse the map and read or listen from anywhere. (proposal)
- At the place (within roughly 100 m): nearby pieces surface on their own while the
  app is open, the place is recorded as visited on the user's profile, and a rating
  given there counts for more than one given remotely. (proposal)

### Ratings and reputation

- Signed-in users rate a piece 1 to 5 stars, once per piece, changeable. (proposal)
- Authors cannot rate their own pieces.
- A contributor's score is derived from the ratings of their pieces. It must not
  increase merely by posting more. (proposal)
- Profile: score, number of pieces, places covered, places visited. (proposal)
- Leaderboard per city. (proposal)

### Accounts

- No account needed to browse, read or listen. (proposal)
- Sign-in required to add a place, add a piece, or rate. (proposal)

### Keeping it clean

- Report button on every piece and place. (proposal)
- Low-rated pieces sink in the ordering. (proposal)
- The owner, as admin, can hide or remove pieces and places and see reports.
- No pre-approval. (proposal)

### Walking screen (sketch)

```
┌──────────────────────────────┐
│  [ map, you are here  • ]    │
│      ◉ Venetian Walls 40 m   │
│      ○ Famagusta Gate 210 m  │
├──────────────────────────────┤
│ Venetian Walls        ★ 4.6  │
│ "Built in 1567 to..."  by @m │
│ ▶ Listen   Read   3 more     │
│ [ + Add your own piece ]     │
└──────────────────────────────┘
```

## Calls made by the assistant after review (owner to confirm)

- **Generation cost.** Translation and audio for all three launch languages are
  produced when a piece is posted or edited, not on a listener's request. Only
  signed-in authors can trigger paid work; anonymous listening never does. Posting
  is rate-limited per account. This replaces "first time anyone asks" above. If
  more languages are added later, on-demand generation for signed-in users can be
  revisited.
- **Cities.** A city is an area the owner defines (Nicosia only at launch). A
  city's leaderboard ranks contributors by the score earned from their pieces
  located in that city. The profile shows one overall score across all pieces.
  Pieces outside any defined city count toward the overall score only.
- **Place names.** Places hold a name per language where known (OpenStreetMap
  provides these for seeded places). The name shown follows the listener's chosen
  language, falling back to whatever exists. User-added places have the name as
  typed.
- **Piece language.** A piece may be written in any language the translation
  service handles; it is translated into the three launch languages.
- **Editing and deleting.** Authors can edit and delete their pieces. An edit keeps
  the ratings and regenerates translations and audio. Deleting an account removes
  that person's pieces and ratings.
- **Large landmarks.** Each place has its own "at the place" radius (default about
  100 m). Long or large landmarks are represented as several places, for example
  the individual bastions and gates of the Venetian walls, not one point.
- **Terms and privacy.** The builder drafts plain-language terms of use and a
  privacy notice for the owner to review; they are required before public launch
  but not before testing with invited users. Contributors keep ownership of their
  pieces and grant the app the right to store, translate, voice and show them.
  Minimum age 16.
- **Map data licence.** Every place records its source (OpenStreetMap, Wikidata,
  user), so seeded data can be separated or attributed as its licence requires.

## Constraints

- A web app only gets location while it is open and on screen. Automatic surfacing
  works with the app open; nothing happens with the phone locked.
- Location and the microphone need HTTPS and the user's permission. The app must
  remain usable (browse the map, pick a place by hand) if location is refused.
- Speech recognition in the browser is not available everywhere; dictation is a
  convenience, never the only way to write.
- OpenStreetMap and Wikipedia data carry attribution and licence terms that the
  app must honour on the map and on seeded places.
- User-written content: the terms of use must give the app the right to store,
  translate, voice and show it.

## Left to the builder

- Data model and exact queries.
- Which sign-in methods to offer.
- Which translation and speech services to use, and the voices.
- Map tile provider and styling.
- The exact formula for contributor score and piece ordering, within the rules
  above (quality over volume; on-site ratings weigh more; few-ratings pieces must
  not outrank well-established ones on one 5-star vote).
- Length limit for a piece (aim for something that listens in about 1 to 2 minutes).
- Distance thresholds for "nearby" and "at the place".
- Visual design, beyond the sketch above.
- Hosting and deployment setup.
- How the seed import is run and how duplicates of seeded places are avoided.
- How starter pieces are produced from Wikipedia articles (which service, prompt
  and length), within the attribution rule above.
