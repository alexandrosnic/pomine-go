import { expect, test, type Locator, type Page } from "@playwright/test";
import { asService, resetDb } from "../db/helpers";
import { signIn, signInWithHandle } from "./helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const M = 111195; // metres per degree of latitude
const run = Date.now().toString(36);
let n = 0;

const P = { lat: 35.174, lng: 33.364 }; // the place the place-page tests rate at
const W = { lat: 35.21, lng: 33.364 }; // a place of its own for the walking screen
const geo = (lat: number, lng: number, accuracy = 0) => ({ latitude: lat, longitude: lng, accuracy });
const north = (p: { lat: number }, m: number) => p.lat + m / M;

let placeId = "";
let walkPlaceId = "";
let authorId = "";
let authorHandle = "";
const pieces: Record<string, string> = {};

async function seedPlace(name: string, p: { lat: number; lng: number }) {
  const { data, error } = await asService()
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names: { en: name }, location: `SRID=4326;POINT(${p.lng} ${p.lat})` })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
}

async function seedPiece(place: string, text: string) {
  const { data, error } = await asService()
    .from("pieces")
    .insert({ place_id: place, author_id: authorId, original_lang: "en", original_text: text })
    .select()
    .single();
  if (error) throw error;
  const { error: rErr } = await asService()
    .from("piece_renditions")
    .insert({ piece_id: data.id, lang: "en", text, audio_path: null, is_translation: false });
  if (rErr) throw rErr;
  return data.id as string;
}

async function signInAs(page: Page, next: string, prefix = "rd") {
  const id = `${run}${++n}`;
  const handle = `${prefix}_${id}`.slice(0, 20);
  await signInWithHandle(page, `rate-${id}@test.local`, handle, next);
  return handle;
}

const piece = (page: Page, text: string): Locator => page.getByTestId("piece").filter({ hasText: text });
const rate = (box: Locator, stars: number) => box.getByRole("button", { name: stars === 1 ? "Rate 1 star" : `Rate ${stars} stars` });

test.beforeAll(async () => {
  await resetDb();
  placeId = await seedPlace("Rating Square", P);
  walkPlaceId = await seedPlace("Walk Rating Corner", W);
  authorHandle = `au_${run}`.slice(0, 20);
  const svc = asService();
  const created = await svc.auth.admin.createUser({ email: `rate-author-${run}@test.local`, password: "test-password-123", email_confirm: true });
  if (created.error) throw created.error;
  authorId = created.data.user.id;
  const { error } = await svc.from("profiles").update({ handle: authorHandle, accepted_terms_at: new Date().toISOString() }).eq("id", authorId);
  if (error) throw error;
  pieces.far = await seedPiece(placeId, "Far rating story.");
  pieces.here = await seedPiece(placeId, "Onsite rating story.");
  pieces.change = await seedPiece(placeId, "Changing rating story.");
  pieces.own = await seedPiece(placeId, "Authors own story.");
  pieces.walk = await seedPiece(walkPlaceId, "Walking rating story.");
});

test.describe("from far away", () => {
  test.use({ geolocation: geo(north(P, 1000), P.lng, 10), permissions: ["geolocation"] });

  test("a reader rates a piece 5 and the displayed quality becomes 3.3 without a rated-here mark", async ({ page }) => {
    await signInAs(page, `/place/${placeId}`);
    const box = piece(page, "Far rating story.");
    await expect(box.locator("[data-fix-accuracy='10']")).toBeVisible();
    await expect(box).toContainText("3.0 (0)");
    await rate(box, 5).click();
    await expect(box).toContainText("3.3 (1)");
    await expect(rate(box, 5)).toHaveAttribute("aria-pressed", "true");
    await expect(box.getByText("rated here")).toHaveCount(0);
  });

  test("changing a rating from 5 to 1 changes the displayed quality from 3.3 to 2.7", async ({ page }) => {
    await signInAs(page, `/place/${placeId}`);
    const box = piece(page, "Changing rating story.");
    await expect(box.locator("[data-fix-accuracy='10']")).toBeVisible();
    await rate(box, 5).click();
    await expect(box).toContainText("3.3 (1)");
    await rate(box, 1).click();
    await expect(box).toContainText("2.7 (1)");
    await expect(rate(box, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(rate(box, 5)).toHaveAttribute("aria-pressed", "false");
  });

  test("a signed-out tap goes to sign-in with the place page as the return path", async ({ page }) => {
    await page.goto(`/place/${placeId}`);
    await piece(page, "Authors own story.").getByRole("button", { name: "Rate 4 stars" }).click();
    await expect(page).toHaveURL(new RegExp(`/auth/sign-in\\?next=${encodeURIComponent(`/place/${placeId}`)}`));
  });
});

test.describe("an author", () => {
  test.use({ geolocation: geo(north(P, 1000), P.lng, 10), permissions: ["geolocation"] });

  test("cannot tap stars on their own piece", async ({ page }) => {
    await signIn(page, `rate-author-${run}@test.local`, `/place/${placeId}`);
    await expect(page).toHaveURL(new RegExp(`/place/${placeId}$`));
    const box = piece(page, "Authors own story.");
    await expect(box.getByRole("img", { name: /out of 5, 0 ratings/ })).toBeVisible();
    await expect(box.getByRole("button", { name: /^Rate / })).toHaveCount(0);
    // another piece by the author is read-only too
    await expect(piece(page, "Far rating story.").getByRole("button", { name: /^Rate / })).toHaveCount(0);
  });
});

test.describe("at the place", () => {
  test.use({ geolocation: geo(north(P, 20), P.lng, 10), permissions: ["geolocation"] });

  test("an on-site rating shows rated here, and the same reader with a 200 m fix does not", async ({ page, context }) => {
    await signInAs(page, `/place/${placeId}`);
    const box = piece(page, "Onsite rating story.");
    await expect(box.locator("[data-fix-accuracy='10']")).toBeVisible(); // the fix has arrived
    await rate(box, 5).click();
    await expect(box).toContainText("3.6 (1)");
    await expect(box.getByText("rated here")).toBeVisible();

    await context.setGeolocation(geo(north(P, 20), P.lng, 200));
    await page.reload();
    const again = piece(page, "Onsite rating story.");
    await expect(again.locator("[data-fix-accuracy='200']")).toBeVisible(); // the 200 m fix is what gets sent
    await expect(again.getByText("rated here")).toBeVisible(); // the stored rating is still on-site
    await rate(again, 5).click();
    await expect(again).toContainText("3.3 (1)");
    await expect(again.getByText("rated here")).toHaveCount(0);
  });

  test("on the walking screen the top piece can be rated and shows rated here", async ({ page, context }) => {
    await context.setGeolocation(geo(north(W, 20), W.lng, 10));
    await signInAs(page, "/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Walking rating story.");
    await expect(card).toContainText("3.0 (0)");
    await expect(card.locator("[data-fix-accuracy='10']")).toBeVisible();
    await rate(card, 5).click();
    await expect(card).toContainText("3.6 (1)");
    await expect(card.getByText("rated here")).toBeVisible();
  });
});
