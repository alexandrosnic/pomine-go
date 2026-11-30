import { expect, test, type Page } from "@playwright/test";
import { asService, asUser, resetDb } from "../db/helpers";
import { signInWithHandle } from "./helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const run = Date.now().toString(36);
const LNG = 33.364;
const A_LAT = 35.174;
const TEXT = "The old gate was rebuilt in 1570 and the lane behind it still smells of bread. ".repeat(2).trim();

let placeA = "";
let n = 0;

async function signInAs(page: Page, next: string) {
  const id = `${run}${++n}`;
  await signInWithHandle(page, `add-${id}@test.local`, `au_${id}`.slice(0, 20), next);
  return `au_${id}`.slice(0, 20);
}

async function post(page: Page, text: string, lang = "en") {
  await page.goto(`/add/piece/${placeA}`);
  await page.getByRole("combobox", { name: "Language" }).selectOption(lang);
  await page.getByLabel("Your piece").fill(text);
  await page.getByRole("button", { name: "Post" }).click();
}

async function pieceIdByText(text: string) {
  const { data, error } = await asService().from("pieces").select("id").eq("original_text", text).single();
  if (error) throw error;
  return data.id as string;
}

test.beforeAll(async () => {
  await resetDb();
  const { data, error } = await asService()
    .from("places")
    .insert({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: "Gate Alpha", tr: "Kapı Alfa" },
      location: `SRID=4326;POINT(${LNG} ${A_LAT})`,
    })
    .select()
    .single();
  if (error) throw error;
  placeA = data.id;
});

test("a signed-out visitor is sent to sign-in", async ({ page }) => {
  await page.goto(`/add/piece/${placeA}`);
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=/);
});

test("the walking screen links to adding a place", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Add a place" })).toHaveAttribute("href", "/add/place");
});

test("a posted piece appears on the place page and a Turkish reader sees the translation", async ({ page, context }) => {
  const handle = await signInAs(page, `/add/piece/${placeA}`);
  await post(page, TEXT);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();
  await expect(page.getByTestId("rendition-status")).toContainText("TR: text ready, audio ready");
  await expect(page.getByText("Audio not ready")).toHaveCount(0);

  await page.getByRole("link", { name: "Back to the place" }).click();
  const piece = page.getByTestId("piece").filter({ hasText: handle });
  await expect(piece).toContainText(TEXT);

  await context.addCookies([{ name: "lang", value: "tr", url: "http://localhost:3000" }]);
  await page.goto(`/place/${placeA}`);
  await expect(page.getByTestId("piece").filter({ hasText: handle })).toContainText(`[tr] ${TEXT}`);
});

test("short text is refused with the message and nothing is saved", async ({ page }) => {
  await signInAs(page, `/add/piece/${placeA}`);
  await post(page, "Too short.");
  await expect(page.getByTestId("form-error")).toHaveText("Write at least 80 characters.");
  await expect(page.getByTestId("char-count")).toContainText("10 / 1200");
});

test("markup in a piece is shown as plain characters", async ({ page }) => {
  await signInAs(page, `/add/piece/${placeA}`);
  const text = `${TEXT} <b>bold</b> <script>window.hacked = 1</script>`;
  await post(page, text);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();
  await page.goto(`/place/${placeA}`);
  const piece = page.getByTestId("piece").filter({ hasText: "<b>bold</b>" });
  await expect(piece).toContainText("<b>bold</b>");
  await expect(piece).toContainText("<script>window.hacked = 1</script>");
  await expect(piece.locator("b, script")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
});

test("a failed audio step still saves the piece, shows Audio not ready, and only the author can retry", async ({ page, browser }) => {
  await signInAs(page, `/add/piece/${placeA}`);
  const text = `${TEXT} FAIL_SPEAK`;
  await post(page, text);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();
  await expect(page.getByText("Audio not ready", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

  await page.goto(`/place/${placeA}`);
  const piece = page.getByTestId("piece").filter({ hasText: "FAIL_SPEAK" });
  await expect(piece).toContainText(text);
  await expect(piece).toContainText("Audio not ready");
  await expect(piece.getByRole("button", { name: "Try again" })).toBeVisible();

  const reader = await browser.newContext({ baseURL: "http://localhost:3000" });
  const readerPage = await reader.newPage();
  await readerPage.goto(`/place/${placeA}`);
  const seen = readerPage.getByTestId("piece").filter({ hasText: "FAIL_SPEAK" });
  await expect(seen).toContainText(text);
  await expect(seen.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(seen.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await reader.close();
});

test("retrying only regenerates the renditions whose audio is missing", async ({ page, context }) => {
  const handle = await signInAs(page, `/add/piece/${placeA}`);
  const text = `${TEXT} Retry me.`;
  await post(page, text);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();
  const pieceId = await pieceIdByText(text);
  const svc = asService();
  // el keeps its audio but gets a sentinel text; tr loses its audio
  expect((await svc.from("piece_renditions").update({ text: "SENTINEL" }).eq("piece_id", pieceId).eq("lang", "el")).error).toBeNull();
  expect((await svc.from("piece_renditions").update({ audio_path: null }).eq("piece_id", pieceId).eq("lang", "tr")).error).toBeNull();

  await context.addCookies([{ name: "lang", value: "tr", url: "http://localhost:3000" }]);
  await page.goto(`/place/${placeA}`);
  const mine = page.getByTestId("piece").filter({ hasText: `@${handle}` });
  await expect(mine).toContainText("Audio not ready");
  await mine.getByRole("button", { name: "Try again" }).click();
  await expect(mine.locator("audio")).toHaveCount(1);

  const { data } = await svc.from("piece_renditions").select("lang, text, audio_path").eq("piece_id", pieceId);
  const by = Object.fromEntries((data ?? []).map((r) => [r.lang, r]));
  expect(by.el.text).toBe("SENTINEL");
  expect(by.tr.audio_path).toBe(`gen/${pieceId}/tr.mp3`);
});

test("editing a rated piece keeps its stars", async ({ page }) => {
  const handle = await signInAs(page, `/add/piece/${placeA}`);
  const original = `${TEXT} Original wording.`;
  await post(page, original);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();

  const pieceId = await pieceIdByText(original);
  const rater = await asUser(`rater_${run}`);
  expect((await rater.rpc("rate_piece", { p_piece_id: pieceId, p_stars: 5 })).error).toBeNull();

  await page.goto(`/place/${placeA}`);
  const mine = () => page.getByTestId("piece").filter({ hasText: `@${handle}` });
  await expect(mine()).toContainText("★ 3.3 (1)");

  await mine().getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Your piece")).toHaveValue(original);
  const edited = `${TEXT} Edited wording.`;
  await page.getByLabel("Your piece").fill(edited);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Your piece is updated.")).toBeVisible();

  await page.goto(`/place/${placeA}`);
  await expect(mine()).toContainText(edited);
  await expect(mine()).toContainText("★ 3.3 (1)");
});

test("deleting a piece removes it and its audio", async ({ page }) => {
  const handle = await signInAs(page, `/add/piece/${placeA}`);
  const text = `${TEXT} To be deleted.`;
  await post(page, text);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();
  const pieceId = await pieceIdByText(text);
  const storage = asService().storage.from("audio");
  expect((await storage.list(`gen/${pieceId}`)).data).toHaveLength(3);

  await page.goto(`/place/${placeA}`);
  const mine = page.getByTestId("piece").filter({ hasText: `@${handle}` });
  await mine.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Delete this piece?")).toBeVisible();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByTestId("piece").filter({ hasText: "To be deleted." })).toHaveCount(0);
  expect((await storage.list(`gen/${pieceId}`)).data).toHaveLength(0);
  const { data } = await asService().from("pieces").select("id").eq("id", pieceId);
  expect(data).toEqual([]);
});

test("dictation and recording render nothing when the browser has no such API", async ({ page }) => {
  await page.addInitScript(() => {
    for (const k of ["SpeechRecognition", "webkitSpeechRecognition", "MediaRecorder"]) {
      Object.defineProperty(window, k, { value: undefined, configurable: true });
    }
  });
  await signInAs(page, `/add/piece/${placeA}`);
  await expect(page.getByLabel("Your piece")).toBeVisible();
  await expect(page.getByRole("button", { name: /dictat/i })).toHaveCount(0);
  await post(page, `${TEXT} No recording API.`);
  await expect(page.getByText("Your piece is posted.")).toBeVisible();
  await expect(page.getByText("Record it yourself")).toHaveCount(0);
});

test.describe("dropping a pin", () => {
  // about 10 m north of place A
  test.use({ geolocation: { latitude: A_LAT + 0.00009, longitude: LNG }, permissions: ["geolocation"] });

  test("a pin next to an existing place asks first, then creates the new place", async ({ page }) => {
    await signInAs(page, "/add/place");
    await expect(page.getByRole("heading", { name: "Add a place" })).toBeVisible();
    await page.getByLabel("Name of the place").fill("Cat Corner");
    await expect(page.getByRole("button", { name: "Add this place" })).toBeEnabled();
    await page.getByRole("button", { name: "Add this place" }).click();

    await expect(page.getByText("Is it one of these?")).toBeVisible();
    const similar = page.getByTestId("similar-place");
    await expect(similar).toHaveCount(1);
    await expect(similar).toContainText("Gate Alpha");
    const metres = Number(/(\d+)\s*m/.exec((await similar.textContent()) ?? "")?.[1]);
    expect(metres).toBeGreaterThanOrEqual(9);
    expect(metres).toBeLessThanOrEqual(11);
    const { data: before } = await asService().from("places").select("id").eq("names->>und", "Cat Corner");
    expect(before).toEqual([]);

    await page.getByRole("button", { name: "No, it's new" }).click();
    await expect(page).toHaveURL(/\/add\/piece\//);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cat Corner");
    const { data } = await asService().from("places").select("source, radius_m, names, created_by").eq("names->>und", "Cat Corner");
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({ source: "user", radius_m: 100, names: { und: "Cat Corner" } });
    expect(data![0].created_by).not.toBeNull();
  });
});
