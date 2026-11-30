import { expect, test } from "@playwright/test";
import { asService, resetDb } from "../db/helpers";
import { signInWithHandle } from "./helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const run = Date.now().toString(36);
const NICOSIA = { lat: 35.174, lng: 33.364 };
const LIMASSOL = { lat: 34.68, lng: 33.04 }; // far outside the Nicosia boundary
const svc = asService();
const GUIDE_ID = "00000000-0000-0000-0000-00000000a11d";
const CARD_SPOT = { lat: 35.2, lng: 33.4 }; // a place of its own, only a user's piece, for the walking card
const MIXED_SPOT = { lat: 35.15, lng: 33.33 }; // a user's piece and a guide piece, for the place page
let mixedPlace = "";
let cardPlace = "";

const handles = { rater: `pf_r_${run}`, one: `pf_one_${run}`, none: `pf_no_${run}`, both: `pf_bo_${run}`, nav: `pf_nv_${run}` };

async function makeUser(handle: string): Promise<string> {
  const created = await svc.auth.admin.createUser({ email: `${handle}@test.local`, password: "test-password-123", email_confirm: true });
  if (created.error) throw created.error;
  const { error } = await svc.from("profiles").update({ handle, accepted_terms_at: new Date().toISOString() }).eq("id", created.data.user.id);
  if (error) throw error;
  return created.data.user.id;
}

async function makePlace(name: string, p: { lat: number; lng: number }): Promise<string> {
  const { data, error } = await svc
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names: { en: name }, location: `SRID=4326;POINT(${p.lng} ${p.lat})` })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
}

async function makePiece(place: string, author: string, text: string): Promise<string> {
  const { data, error } = await svc
    .from("pieces")
    .insert({ place_id: place, author_id: author, original_lang: "en", original_text: text })
    .select()
    .single();
  if (error) throw error;
  const { error: rErr } = await svc.from("piece_renditions").insert({ piece_id: data.id, lang: "en", text, audio_path: null, is_translation: false });
  if (rErr) throw rErr;
  return data.id as string;
}

async function rate(piece: string, rater: string, stars = 5) {
  const { error } = await svc.from("ratings").insert({ piece_id: piece, user_id: rater, stars, on_site: false });
  if (error) throw error;
}

test.beforeAll(async () => {
  await resetDb();
  const rater = await makeUser(handles.rater);
  const one = await makeUser(handles.one);
  const none = await makeUser(handles.none);
  const both = await makeUser(handles.both);
  const nav = await makeUser(handles.nav);
  const square = await makePlace("Profile Square", NICOSIA);
  const beach = await makePlace("Profile Beach", LIMASSOL);
  await rate(await makePiece(square, one, "The one rated story."), rater);
  await makePiece(square, none, "The unrated story.");
  await rate(await makePiece(square, both, "Nicosia story of both."), rater, 3); // quality 3.0 adds nothing
  await rate(await makePiece(beach, both, "Limassol story of both."), rater);
  mixedPlace = await makePlace("Mixed Corner", MIXED_SPOT);
  await makePiece(mixedPlace, nav, "A user story at the mixed corner.");
  await makePiece(mixedPlace, GUIDE_ID, "A guide story at the mixed corner.");
  cardPlace = await makePlace("Card Corner", CARD_SPOT);
  await makePiece(cardPlace, nav, "A user story on the card.");
});

test("a profile shows score 33, 1 piece, its place link and quality after one remote 5-star rating", async ({ page }) => {
  await page.goto(`/u/${handles.one}`);
  await expect(page.getByRole("heading", { name: `@${handles.one}` })).toBeVisible();
  await expect(page.getByTestId("stat-score")).toHaveText("33");
  await expect(page.getByTestId("stat-pieces")).toHaveText("1");
  await expect(page.getByTestId("stat-covered")).toHaveText("1");
  await expect(page.getByTestId("stat-visited")).toHaveText("0");
  const item = page.getByTestId("profile-piece");
  await expect(item).toContainText("The one rated story.");
  await expect(item).toContainText("3.3 (1)");
  await expect(item.getByRole("link", { name: "Profile Square", exact: true })).toHaveAttribute("href", /\/place\/[0-9a-f-]+$/);
});

test("the Nicosia board lists the rated author at rank 1 above the unrated author", async ({ page }) => {
  await page.goto("/leaderboard/nicosia");
  await expect(page.getByRole("heading", { name: "Top contributors in Nicosia" })).toBeVisible();
  const rows = page.getByTestId("board-row");
  const first = rows.nth(0);
  await expect(first.getByTestId("rank")).toHaveText("1");
  await expect(first.getByRole("link", { name: `@${handles.one}`, exact: true })).toHaveAttribute("href", `/u/${handles.one}`);
  await expect(first.getByTestId("row-score")).toHaveText("33");
  const none = rows.filter({ hasText: `@${handles.none}` });
  await expect(none.getByTestId("row-score")).toHaveText("0");
  const rank = async (r: typeof none) => Number(await r.getByTestId("rank").textContent());
  expect(await rank(none)).toBeGreaterThan(1);
});

test("the guide house account has no profile and an unknown city has no board", async ({ page }) => {
  expect((await page.goto("/u/guide"))?.status()).toBe(404);
  expect((await page.goto("/leaderboard/atlantis"))?.status()).toBe(404);
  await page.goto("/leaderboard/nicosia");
  await expect(page.getByRole("link", { name: "@guide" })).toHaveCount(0);
});

test("a piece outside the Nicosia boundary raises the profile score but not the Nicosia board score", async ({ page }) => {
  await page.goto(`/u/${handles.both}`);
  await expect(page.getByTestId("stat-score")).toHaveText("33");
  await expect(page.getByTestId("stat-pieces")).toHaveText("2");
  await expect(page.getByTestId("stat-covered")).toHaveText("2");
  await page.goto("/leaderboard/nicosia");
  const row = page.getByTestId("board-row").filter({ hasText: `@${handles.both}` });
  await expect(row.getByTestId("row-score")).toHaveText("0");
  await expect(row.getByTestId("row-pieces")).toHaveText("1 piece");
});

test("the header links to the leaderboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Leaderboard", exact: true }).click();
  await expect(page).toHaveURL(/\/leaderboard\/nicosia$/);
});

test("on a place page a user's @handle links to their profile and the house @guide is plain text", async ({ page }) => {
  await page.goto(`/place/${mixedPlace}`);
  const user = page.getByTestId("piece").filter({ hasText: "A user story at the mixed corner." });
  await expect(user.getByRole("link", { name: `@${handles.nav}`, exact: true })).toHaveAttribute("href", `/u/${handles.nav}`);
  const guide = page.getByTestId("piece").filter({ hasText: "A guide story at the mixed corner." });
  await expect(guide.getByText("@guide", { exact: true })).toBeVisible();
  await expect(guide.getByRole("link", { name: "@guide" })).toHaveCount(0);
});

test.describe("on the walking screen", () => {
  test.use({ geolocation: { latitude: CARD_SPOT.lat, longitude: CARD_SPOT.lng, accuracy: 10 }, permissions: ["geolocation"] });

  test("the place card links the author's @handle to their profile", async ({ page }) => {
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("A user story on the card.");
    await expect(card.getByRole("link", { name: `@${handles.nav}`, exact: true })).toHaveAttribute("href", `/u/${handles.nav}`);
  });
});

test.describe("on the walking screen at a house piece", () => {
  test.use({ geolocation: { latitude: MIXED_SPOT.lat, longitude: MIXED_SPOT.lng, accuracy: 10 }, permissions: ["geolocation"] });

  test("the place card shows the house @guide as plain text", async ({ page }) => {
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("A guide story at the mixed corner.");
    await expect(card.getByText("@guide", { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "@guide" })).toHaveCount(0);
  });
});

test("the signed-in header handle links to the user's own profile", async ({ page }) => {
  const handle = `pf_in_${run}`;
  await signInWithHandle(page, `${handle}@test.local`, handle, "/");
  await expect(page.getByTestId("auth-handle")).toHaveAttribute("href", `/u/${handle}`);
  await page.getByTestId("auth-handle").click();
  await expect(page.getByRole("heading", { name: `@${handle}` })).toBeVisible();
});
