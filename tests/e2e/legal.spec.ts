import { expect, test } from "@playwright/test";
import { asService, resetDb } from "../db/helpers";
import { signIn } from "./helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const run = Date.now().toString(36);
const svc = asService();
const GUIDE = "00000000-0000-0000-0000-00000000a11d";
const SPOT = { lat: 35.18, lng: 33.37 };
const ARTICLE = "https://en.wikipedia.org/wiki/Selimiye_Mosque,_Nicosia";
const handles = { leaver: `lg_lv_${run}`, stayer: `lg_st_${run}`, wrong: `lg_wr_${run}` };

let place = "";
const pieces: Record<string, string> = {};

async function makeUser(handle: string): Promise<string> {
  const created = await svc.auth.admin.createUser({ email: `${handle}@test.local`, password: "test-password-123", email_confirm: true });
  if (created.error) throw created.error;
  const { error } = await svc.from("profiles").update({ handle, accepted_terms_at: new Date().toISOString() }).eq("id", created.data.user.id);
  if (error) throw error;
  return created.data.user.id;
}

async function makePiece(author: string, text: string, attributionUrl: string | null = null): Promise<string> {
  const { data, error } = await svc
    .from("pieces")
    .insert({ place_id: place, author_id: author, original_lang: "en", original_text: text, attribution_url: attributionUrl })
    .select()
    .single();
  if (error) throw error;
  const { error: rErr } = await svc.from("piece_renditions").insert({ piece_id: data.id, lang: "en", text, audio_path: null, is_translation: false });
  if (rErr) throw rErr;
  return data.id as string;
}

async function putAudio(path: string) {
  const up = await svc.storage.from("audio").upload(path, new Uint8Array([1, 2, 3]), { contentType: "audio/mpeg", upsert: true });
  if (up.error) throw up.error;
}

async function audioExists(pieceId: string): Promise<boolean> {
  const gen = await svc.storage.from("audio").list(`gen/${pieceId}`);
  const own = await svc.storage.from("audio").list("own", { search: pieceId });
  return (gen.data ?? []).length > 0 || (own.data ?? []).some((f) => f.name === pieceId);
}

test.beforeAll(async () => {
  await resetDb();
  const leaver = await makeUser(handles.leaver);
  const stayer = await makeUser(handles.stayer);
  await makeUser(handles.wrong);
  const { data, error } = await svc
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names: { en: "Legal Gate" }, location: `SRID=4326;POINT(${SPOT.lng} ${SPOT.lat})` })
    .select()
    .single();
  if (error) throw error;
  place = data.id as string;
  pieces.wiki = await makePiece(GUIDE, "A starter piece about the gate.", ARTICLE);
  pieces.odd = await makePiece(GUIDE, "A piece with an odd source.", "https://example.com/not-wikipedia");
  pieces.leaver = await makePiece(leaver, "Leaver story to be deleted.");
  pieces.stayer = await makePiece(stayer, "Stayer story that remains.");
  await putAudio(`gen/${pieces.leaver}/en.mp3`);
  await putAudio(`own/${pieces.leaver}`);
  await putAudio(`gen/${pieces.stayer}/en.mp3`);
});

for (const [path, heading] of [
  ["/terms", "Terms of use"],
  ["/privacy", "Privacy notice"],
] as const) {
  test(`${path} renders with the draft line and is linked from the footer`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: path === "/terms" ? "Terms" : "Privacy", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("Draft, pending owner review")).toBeVisible();
    await expect(page.getByText("[owner to add contact address]")).toBeVisible();
  });
}

test("terms and privacy state the required points", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.getByText("16 or older")).toBeVisible();
  await expect(page.getByText("keep ownership")).toBeVisible();
  await page.goto("/privacy");
  const body = page.getByRole("main");
  await expect(body).toContainText("your position is sent to our database to look up places near you");
  await expect(body).toContainText("Your coordinates are not stored");
  await expect(body).toContainText("the pin position you chose is stored and shown publicly");
  await expect(body).not.toContainText("sent to the server only when");
  for (const word of ["OpenFreeMap", "Supabase", "Google", "hosting provider", "Delete my account"]) {
    await expect(page.getByText(word).first()).toBeVisible();
  }
});

test("the footer credits OpenStreetMap on every page", async ({ page }) => {
  await page.goto("/leaderboard/nicosia");
  await expect(page.getByRole("contentinfo")).toContainText("Map data © OpenStreetMap contributors");
});

test("a starter piece links its Wikipedia article; a non-Wikipedia source is plain text", async ({ page }) => {
  await page.goto(`/place/${place}`);
  const wiki = page.getByTestId("piece").filter({ hasText: "A starter piece about the gate." });
  await expect(wiki).toContainText("From Wikipedia, CC BY-SA");
  const link = wiki.getByRole("link", { name: "Wikipedia" });
  await expect(link).toHaveAttribute("href", ARTICLE);
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(link).toHaveAttribute("target", "_blank");
  const odd = page.getByTestId("piece").filter({ hasText: "A piece with an odd source." });
  await expect(odd).toContainText("From Wikipedia, CC BY-SA");
  await expect(odd.getByRole("link", { name: "Wikipedia" })).toHaveCount(0);
  await expect(page.getByTestId("piece").filter({ hasText: "Stayer story" })).not.toContainText("CC BY-SA");
});

test("a place from OpenStreetMap shows its credit on the place page", async ({ page }) => {
  await page.goto(`/place/${place}`);
  const credit = page.getByRole("main").getByRole("link", { name: "© OpenStreetMap contributors" });
  await expect(credit).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
});

test.describe("walking screen", () => {
  test.use({ geolocation: { latitude: SPOT.lat, longitude: SPOT.lng, accuracy: 10 }, permissions: ["geolocation"] });

  test("the card shows both credits and the map attribution is visible and expanded", async ({ page }) => {
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Legal Gate");
    await expect(card.getByRole("link", { name: "© OpenStreetMap contributors" })).toBeVisible();
    await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText("© OpenStreetMap contributors");
    await expect(page.locator(".maplibregl-ctrl-attrib")).not.toHaveClass(/maplibregl-compact/);
  });
});

test("deleting an account needs the typed handle, then removes the account, pieces and audio", async ({ page }) => {
  const handle = handles.leaver;
  await signIn(page, `${handle}@test.local`, `/u/${handle}`);
  await expect(page.getByRole("heading", { name: `@${handle}` })).toBeVisible();
  await page.getByRole("button", { name: "Delete my account" }).click();
  const confirm = page.getByRole("button", { name: "Delete forever" });
  await expect(confirm).toBeDisabled();

  // a wrong handle does nothing
  await page.getByLabel("Type your handle to confirm").fill(handles.stayer);
  await expect(confirm).toBeDisabled();
  await confirm.click({ force: true });
  await expect(page.getByLabel("Type your handle to confirm")).toBeVisible();
  expect((await svc.from("pieces").select("id").eq("id", pieces.leaver)).data).toHaveLength(1);
  expect(await audioExists(pieces.leaver)).toBe(true);

  await page.getByLabel("Type your handle to confirm").fill(handle);
  await confirm.click();

  await expect(page.getByText("Your account was deleted.")).toBeVisible();
  await expect(page).toHaveURL(/\/$/); // the notice parameter is removed, so a reload does not repeat it
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

  expect((await page.goto(`/u/${handle}`))?.status()).toBe(404);
  await page.goto(`/place/${place}`);
  await expect(page.getByText("Stayer story that remains.")).toBeVisible();
  await expect(page.getByText("Leaver story to be deleted.")).toHaveCount(0);
  expect(await audioExists(pieces.leaver)).toBe(false);
  expect(await audioExists(pieces.stayer)).toBe(true);
  const left = await svc.from("profiles").select("id").eq("handle", handle);
  expect(left.data).toHaveLength(0);
  const stayer = await svc.from("profiles").select("id").eq("handle", handles.stayer);
  expect(stayer.data).toHaveLength(1);
});

test("the delete button appears only on one's own profile", async ({ page }) => {
  await page.goto(`/u/${handles.stayer}`);
  await expect(page.getByRole("button", { name: "Delete my account" })).toHaveCount(0);
  await signIn(page, `${handles.wrong}@test.local`, `/u/${handles.stayer}`);
  await expect(page.getByRole("heading", { name: `@${handles.stayer}` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete my account" })).toHaveCount(0);
  await page.goto(`/u/${handles.wrong}`);
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeVisible();
});
