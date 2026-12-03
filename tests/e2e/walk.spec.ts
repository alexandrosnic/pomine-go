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
    await page.getByRole("button", { name: "TR", exact: true }).click();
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
    // start above the expanded attribution control, which can cover the bottom of the map
    await page.mouse.move(x, box.y + box.height - 100);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 10, { steps: 10 });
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

test.describe("map position handling", () => {
  test.use({ geolocation: USER, permissions: ["geolocation"] });

  const dot = (page: import("@playwright/test").Page) => page.getByLabel("Your position");

  async function panAway(page: import("@playwright/test").Page) {
    const box = (await page.locator(".maplibregl-canvas").boundingBox())!;
    const x = box.x + box.width / 2;
    // start above the expanded attribution control, which can cover the bottom of the map
    await page.mouse.move(x, box.y + box.height - 100);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 10, { steps: 10 });
    await page.mouse.up();
  }

  test("the map keeps its place after a new fix and Recentre brings the user back", async ({ page, context }) => {
    await page.goto("/");
    await expect(dot(page)).toBeInViewport();
    await panAway(page);
    await expect(dot(page)).not.toBeInViewport();
    await context.setGeolocation({ latitude: USER.latitude + 0.00005, longitude: USER.longitude });
    await page.waitForTimeout(1000);
    await expect(dot(page)).not.toBeInViewport();
    await page.getByRole("button", { name: "Recentre" }).click();
    await expect(dot(page)).toBeInViewport();
    const canvas = (await page.locator(".maplibregl-canvas").boundingBox())!;
    await expect
      .poll(async () => {
        const d = (await dot(page).boundingBox())!;
        return Math.abs(d.y + d.height / 2 - (canvas.y + canvas.height / 2));
      })
      .toBeLessThan(6);
  });

  test("a transient position error keeps the last fix; only a refusal shows the notice", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __geoFail: (code: number) => void };
      let onError: ((e: unknown) => void) | undefined;
      navigator.geolocation.watchPosition = (ok, err) => {
        onError = err as (e: unknown) => void;
        ok({ coords: { latitude: 35.174, longitude: 33.364, accuracy: 5 } } as GeolocationPosition);
        return 1;
      };
      w.__geoFail = (code) => onError?.({ code, message: "x" });
    });
    await page.goto("/");
    await expect(page.getByTestId("nearby-item").first()).toContainText("Gate Alpha");
    await page.evaluate(() => (window as unknown as { __geoFail: (c: number) => void }).__geoFail(2));
    await page.waitForTimeout(500);
    await expect(page.getByTestId("nearby-item").first()).toContainText("Gate Alpha");
    await expect(page.getByText("Location is off. Tap a place on the map.")).toBeHidden();
    await page.evaluate(() => (window as unknown as { __geoFail: (c: number) => void }).__geoFail(1));
    await expect(page.getByText("Location is off. Tap a place on the map.")).toBeVisible();
  });
});
