import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { asService, resetDb } from "../db/helpers";
import { signIn, signInWithHandle } from "./helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const run = Date.now().toString(36);
const svc = asService();
const BASE = "http://localhost:3000";
const SPOT = { lat: 35.19, lng: 33.38 }; // the piece place
const NEAR = { lat: 35.1905, lng: 33.38 }; // the place that gets hidden, a few dozen metres away
const CONTROL = { lat: 35.1895, lng: 33.38 }; // stays visible, proves the nearby list loaded
const handles = { author: `ad_au_${run}`, rater: `ad_rt_${run}`, admin: `ad_ad_${run}`, user: `ad_us_${run}`, other: `ad_ot_${run}` };
const PIECE_TEXT = `Admin test story ${run}.`;
const REASON = `This is <b>wrong</b> ${run}`;
let spot = "";
let nearPlace = "";
let pieceId = "";
let userPage: Page;
let adminPage: Page;
const contexts: BrowserContext[] = [];

async function makeUser(handle: string, isAdmin = false): Promise<string> {
  const created = await svc.auth.admin.createUser({ email: `${handle}@test.local`, password: "test-password-123", email_confirm: true });
  if (created.error) throw created.error;
  const { error } = await svc
    .from("profiles")
    .update({ handle, is_admin: isAdmin, accepted_terms_at: new Date().toISOString() })
    .eq("id", created.data.user.id);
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

async function anonymous(browser: Browser, geo?: { latitude: number; longitude: number; accuracy: number }): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: BASE,
    ...(geo ? { geolocation: geo, permissions: ["geolocation"] } : {}),
  });
  contexts.push(ctx);
  return ctx.newPage();
}

async function score(page: Page): Promise<string | null> {
  await page.goto(`/u/${handles.author}`);
  return page.getByTestId("stat-score").textContent();
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDb();
  const author = await makeUser(handles.author);
  const rater = await makeUser(handles.rater);
  await makeUser(handles.admin, true);
  await makeUser(handles.other);
  spot = await makePlace(`Admin Square ${run}`, SPOT);
  nearPlace = await makePlace(`Hidden Soon ${run}`, NEAR);
  await makePlace(`Control Corner ${run}`, CONTROL);
  const pc = await svc
    .from("pieces")
    .insert({ place_id: spot, author_id: author, original_lang: "en", original_text: PIECE_TEXT })
    .select()
    .single();
  if (pc.error) throw pc.error;
  pieceId = pc.data.id as string;
  const rt = await svc.from("piece_renditions").insert({ piece_id: pieceId, lang: "en", text: PIECE_TEXT, audio_path: null, is_translation: false });
  if (rt.error) throw rt.error;
  const rate = await svc.from("ratings").insert({ piece_id: pieceId, user_id: rater, stars: 5, on_site: false });
  if (rate.error) throw rate.error;

  const uctx = await browser.newContext({ baseURL: BASE, ...(await import("@playwright/test")).devices["Pixel 7"] });
  contexts.push(uctx);
  userPage = await uctx.newPage();
  await signInWithHandle(userPage, `${handles.user}@test.local`, handles.user, "/");
  const actx = await browser.newContext({ baseURL: BASE, ...(await import("@playwright/test")).devices["Pixel 7"] });
  contexts.push(actx);
  adminPage = await actx.newPage();
  await signIn(adminPage, `${handles.admin}@test.local`, "/");
  await expect(adminPage.getByTestId("auth-handle")).toHaveText(handles.admin);
});

test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test("a signed-in user reports a piece and sees the thanks", async () => {
  await userPage.goto(`/place/${spot}`);
  const piece = userPage.getByTestId("piece").filter({ hasText: PIECE_TEXT });
  await piece.getByRole("button", { name: "Report piece", exact: true }).click();
  await piece.getByRole("textbox").fill(REASON);
  await expect(piece.getByText(`${REASON.length}/300`)).toBeVisible();
  await piece.getByRole("button", { name: "Send", exact: true }).click();
  await expect(piece.getByText("Thanks. We'll take a look.")).toBeVisible();
  const { data, error } = await svc.from("reports").select("reason, target_type, target_id").eq("target_id", pieceId);
  expect(error).toBeNull();
  expect(data).toEqual([{ reason: REASON, target_type: "piece", target_id: pieceId }]);
});

test("a non-admin gets 404 on /admin, sees no Admin link, and the piece stays visible to everyone", async ({ browser }) => {
  expect((await userPage.goto("/admin"))?.status()).toBe(404);
  await userPage.goto("/");
  await expect(userPage.getByTestId("auth-handle")).toHaveText(handles.user);
  await expect(userPage.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  const anon = await anonymous(browser);
  expect((await anon.goto("/admin"))?.status()).toBe(404);
  await anon.goto(`/place/${spot}`);
  await expect(anon.getByTestId("piece").filter({ hasText: PIECE_TEXT })).toHaveCount(1);
});

test("a signed-out visitor can open Report and is sent to sign-in on Send, creating no report", async ({ browser }) => {
  const anon = await anonymous(browser);
  await anon.goto(`/place/${spot}`);
  const piece = anon.getByTestId("piece").filter({ hasText: PIECE_TEXT });
  await piece.getByRole("button", { name: "Report piece", exact: true }).click();
  await piece.getByRole("textbox").fill("spam");
  await piece.getByRole("button", { name: "Send", exact: true }).click();
  await expect(anon).toHaveURL(new RegExp(`/auth/sign-in\\?next=${encodeURIComponent(`/place/${spot}`).replace(/%/g, "%")}`));
  expect((await svc.from("reports").select("id").eq("target_id", pieceId)).data).toHaveLength(1);
});

test("the admin sees the report, hides the piece, the score drops, and unhiding restores both", async ({ browser }) => {
  await adminPage.goto("/admin");
  await expect(adminPage.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
  const row = adminPage.getByTestId("report").filter({ hasText: PIECE_TEXT });
  await expect(row.getByTestId("report-reason")).toHaveText(REASON); // plain text, tags not interpreted
  await expect(row).toContainText(`@${handles.user}`);
  await expect(row).toContainText(`@${handles.author}`);
  await expect(row).toContainText(`Admin Square ${run}`);
  await expect(row.getByRole("button", { name: "Regenerate audio" })).toBeVisible();

  const anon = await anonymous(browser);
  expect(await score(anon)).toBe("33");

  await row.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(row.getByRole("button", { name: "Unhide", exact: true })).toBeVisible();
  await expect(row).toContainText("hidden");
  await anon.goto(`/place/${spot}`);
  await expect(anon.getByTestId("piece").filter({ hasText: PIECE_TEXT })).toHaveCount(0);
  expect(await score(anon)).toBe("0");

  await row.getByRole("button", { name: "Unhide", exact: true }).click();
  await expect(row.getByRole("button", { name: "Hide", exact: true })).toBeVisible();
  await anon.goto(`/place/${spot}`);
  await expect(anon.getByTestId("piece").filter({ hasText: PIECE_TEXT })).toHaveCount(1);
  expect(await score(anon)).toBe("33");
});

test("Resolve removes the row from /admin", async () => {
  await adminPage.goto("/admin");
  const row = adminPage.getByTestId("report").filter({ hasText: PIECE_TEXT });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(adminPage.getByTestId("report").filter({ hasText: PIECE_TEXT })).toHaveCount(0);
  const { data, error } = await svc.from("reports").select("resolved_at").eq("target_id", pieceId);
  expect(error).toBeNull();
  expect(data![0].resolved_at).not.toBeNull();
});

test("hiding a reported place removes it from the nearby list for an anonymous visitor", async ({ browser }) => {
  await userPage.goto(`/place/${nearPlace}`);
  await userPage.getByRole("button", { name: "Report place", exact: true }).click();
  await userPage.getByRole("textbox").fill("not a real place");
  await userPage.getByRole("button", { name: "Send", exact: true }).click();
  await expect(userPage.getByText("Thanks. We'll take a look.")).toBeVisible();

  const anon = await anonymous(browser, { latitude: SPOT.lat, longitude: SPOT.lng, accuracy: 10 });
  await anon.goto("/");
  await expect(anon.getByTestId("nearby-item").filter({ hasText: `Control Corner ${run}` })).toHaveCount(1);
  await expect(anon.getByTestId("nearby-item").filter({ hasText: `Hidden Soon ${run}` })).toHaveCount(1);

  await adminPage.goto("/admin");
  const row = adminPage.getByTestId("report").filter({ hasText: `Hidden Soon ${run}` });
  await row.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(row.getByRole("button", { name: "Unhide", exact: true })).toBeVisible();

  await anon.reload();
  await expect(anon.getByTestId("nearby-item").filter({ hasText: `Control Corner ${run}` })).toHaveCount(1);
  await expect(anon.getByTestId("nearby-item").filter({ hasText: `Hidden Soon ${run}` })).toHaveCount(0);
});
