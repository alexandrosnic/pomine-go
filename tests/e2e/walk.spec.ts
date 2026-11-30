import { expect, test } from "@playwright/test";
import { asService, asUser, resetDb, userId } from "../db/helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const GUIDE = "00000000-0000-0000-0000-00000000a11d";
const USER = { latitude: 35.174, longitude: 33.364 };
const A_LAT = 35.17436; // about 40 m north of USER
const B_LAT = 35.176; // about 220 m north of USER
const LNG = 33.364;

let placeA = "";

async function seedPlace(names: Record<string, string>, lat: number) {
  const { data, error } = await asService()
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names, location: `SRID=4326;POINT(${LNG} ${lat})` })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
}

async function seedPiece(placeId: string, authorId: string, text: string) {
  const { error } = await asService()
    .from("pieces")
    .insert({ place_id: placeId, author_id: authorId, original_lang: "en", original_text: text });
  if (error) throw error;
}

test.beforeAll(async () => {
  await resetDb();
  const alice = await userId(await asUser("alice"));
  placeA = await seedPlace({ en: "Gate Alpha", tr: "Kapı Alfa" }, A_LAT);
  const placeB = await seedPlace({ en: "Han Beta" }, B_LAT);
  // house pieces sort ahead of equal-quality user pieces
  await seedPiece(placeA, GUIDE, "Alpha top piece from the guide.");
  await seedPiece(placeA, alice, "Alpha second piece from Alice.");
  await seedPiece(placeB, alice, "Beta only piece.");
});

test.describe("location granted", () => {
  test.use({ geolocation: USER, permissions: ["geolocation"] });

  test("nearby list shows A first with its distance and the card shows its top piece", async ({ page }) => {
    await page.goto("/");
    const first = page.getByTestId("nearby-item").first();
    await expect(first).toContainText("Gate Alpha");
    const text = (await first.textContent()) ?? "";
    const metres = Number(/(\d+)\s*m/.exec(text)?.[1]);
    expect(metres).toBeGreaterThanOrEqual(30);
    expect(metres).toBeLessThanOrEqual(50);
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Alpha top piece from the guide.");
    await expect(card).toContainText("1 more");
  });

  test("switching to Turkish shows the Turkish name", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("nearby-item").first()).toContainText("Gate Alpha");
    await page.getByRole("button", { name: "TR" }).click();
    await expect(page.getByTestId("nearby-item").first()).toContainText("Kapı Alfa");
    await expect(page.getByTestId("place-card")).toContainText("Kapı Alfa");
  });
});

test.describe("location denied", () => {
  test.use({ permissions: [] });

  test("map renders, notice shows, and tapping a marker opens its card", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Location is off. Tap a place on the map.")).toBeVisible();
    await expect(page.getByTestId("nearby-item")).toHaveCount(0);
    await expect(page.locator(".maplibregl-canvas")).toBeVisible();
    await page.getByRole("button", { name: "Han Beta" }).click();
    await expect(page.getByTestId("place-card")).toContainText("Beta only piece.");
  });
});

test.describe("selection and failures", () => {
  test.use({ geolocation: USER, permissions: ["geolocation"] });

  test("a failed pieces request shows the failure line, not the empty message", async ({ page }) => {
    await page.route("**/rpc/pieces_for_place*", (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Couldn't load this. Tap to retry.");
    await expect(card).not.toContainText("No pieces here yet.");
  });
});

test.describe("location denied, pan", () => {
  test.use({ permissions: [] });

  test("the selected card stays after its place leaves the viewport", async ({ page }) => {
    await page.goto("/");
    const marker = page.getByRole("button", { name: "Han Beta" });
    await marker.click();
    await expect(page.getByTestId("place-card")).toContainText("Beta only piece.");
    const box = (await page.locator(".maplibregl-canvas").boundingBox())!;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height - 30);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 20, { steps: 10 });
    await page.mouse.up();
    await expect(marker).not.toBeInViewport();
    await expect(page.getByTestId("place-card")).toContainText("Beta only piece.");
  });
});

test.describe("first visit in Turkish", () => {
  test.use({ locale: "tr-TR", permissions: [] });

  test("the detected language is persisted so server pages match", async ({ page, context }) => {
    await page.goto("/");
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "lang")?.value).toBe("tr");
    await page.goto(`/place/${placeA}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kapı Alfa");
  });
});

test("place page lists all pieces in display order", async ({ page }) => {
  await page.goto(`/place/${placeA}`);
  const pieces = page.getByTestId("piece");
  await expect(pieces).toHaveCount(2);
  await expect(pieces.nth(0)).toContainText("Alpha top piece from the guide.");
  await expect(pieces.nth(1)).toContainText("Alpha second piece from Alice.");
});
