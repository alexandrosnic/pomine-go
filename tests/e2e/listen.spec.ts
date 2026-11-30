import { expect, test, type Locator, type Page } from "@playwright/test";
import { asService, resetDb } from "../db/helpers";
import { signInWithHandle } from "./helpers";

try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}

const M = 111195; // metres per degree of latitude
const run = Date.now().toString(36);
let n = 0;

// Place A (with audio), Charlie and Delta (overlapping, 40 m apart), Echo and Foxtrot (each with audio, 250 m apart).
const A = { lat: 35.174, lng: 33.364 };
const C = { lat: 35.19, lng: 33.364 };
const D = { lat: C.lat + 40 / M, lng: 33.364 };
const G = { lat: A.lat, lng: A.lng - 0.00165 }; // about 150 m west of A, piece with audio
const H = { lat: A.lat, lng: A.lng + 0.00165 }; // about 150 m east of A, piece without audio
const E = { lat: 35.174, lng: 33.38 };
const F = { lat: E.lat + 250 / M, lng: 33.38 };

const north = (p: { lat: number }, m: number) => p.lat + m / M;
const geo = (lat: number, lng: number, accuracy = 0) => ({ latitude: lat, longitude: lng, accuracy });

// A valid, silent, 8 kHz 8-bit mono WAV: the fake speech provider's bytes cannot be played.
function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const len = rate * seconds;
  const b = Buffer.alloc(44 + len, 0x80);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + len, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write("data", 36);
  b.writeUInt32LE(len, 40);
  return b;
}

async function seedPlace(name: string, p: { lat: number; lng: number }) {
  const { data, error } = await asService()
    .from("places")
    .insert({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: name },
      location: `SRID=4326;POINT(${p.lng} ${p.lat})`,
    })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
}

// A guide piece with an English rendition whose audio is a real file in the public `audio` bucket.
async function seedPiece(placeId: string, text: string, audio?: { path: string; seconds: number }) {
  const svc = asService();
  const { data, error } = await svc
    .from("pieces")
    .insert({ place_id: placeId, author_id: "00000000-0000-0000-0000-00000000a11d", original_lang: "en", original_text: text })
    .select()
    .single();
  if (error) throw error;
  let audioPath: string | null = null;
  if (audio) {
    const up = await svc.storage.from("audio").upload(audio.path, silentWav(audio.seconds), { contentType: "audio/wav", upsert: true });
    if (up.error) throw up.error;
    audioPath = audio.path;
  }
  const { error: rErr } = await svc
    .from("piece_renditions")
    .insert({ piece_id: data.id, lang: "en", text, audio_path: audioPath, is_translation: false });
  if (rErr) throw rErr;
}

const playing = (audio: Locator) => audio.evaluate((a: HTMLAudioElement) => !a.paused);
const srcEnds = (audio: Locator, suffix: string) => audio.evaluate((a: HTMLAudioElement, s) => a.currentSrc.endsWith(s), suffix);
const mark = (page: Page) => page.evaluate(() => ((document.querySelector("audio") as unknown as { __mark: string }).__mark = "tap-time"));
const marked = (page: Page) =>
  page.evaluate(() => ({
    count: document.querySelectorAll("audio").length,
    mark: (document.querySelector("audio") as unknown as { __mark?: string }).__mark,
  }));
const walkToggle = (page: Page) => page.getByRole("button", { name: "Walk mode" });

test.beforeAll(async () => {
  await resetDb();
  const placeA = await seedPlace("Gate Alpha", A);
  await seedPiece(placeA, "Alpha story with real audio for the player.", { path: `e2e-${run}/a.wav`, seconds: 8 });
  await seedPiece(await seedPlace("Plain Gamma", G), "Gamma story.", { path: `e2e-${run}/g.wav`, seconds: 3 });
  await seedPiece(await seedPlace("Silent Hotel", H), "Hotel story without audio.");
  await seedPiece(await seedPlace("Gate Charlie", C), "Charlie story.");
  await seedPiece(await seedPlace("Han Delta", D), "Delta story.");
  await seedPiece(await seedPlace("Hall Echo", E), "Echo story.", { path: `e2e-${run}/e.wav`, seconds: 5 });
  await seedPiece(await seedPlace("Hall Foxtrot", F), "Foxtrot story.", { path: `e2e-${run}/f.wav`, seconds: 5 });
});

test.describe("listening", () => {
  test.use({ geolocation: geo(north(A, -20), A.lng), permissions: ["geolocation"] });

  test("tapping Listen starts the audio element playing", async ({ page }) => {
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Alpha story with real audio");
    const audio = page.locator("audio");
    expect(await playing(audio)).toBe(false);
    await card.getByRole("button", { name: "Listen", exact: true }).click();
    await expect.poll(() => playing(audio)).toBe(true);
    await expect(card.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Pause", exact: true }).click();
    await expect.poll(() => playing(audio)).toBe(false);
  });
});

test.describe("now playing bar", () => {
  test.use({ geolocation: geo(north(A, -20), A.lng), permissions: ["geolocation"] });

  async function startAlpha(page: Page) {
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Alpha story with real audio");
    await card.getByRole("button", { name: "Listen", exact: true }).click();
    await expect.poll(() => playing(page.locator("audio"))).toBe(true);
  }

  test("after selecting another place the bar names the playing piece and pauses and resumes it", async ({ page }) => {
    await startAlpha(page);
    await page.getByRole("button", { name: "Plain Gamma", exact: true }).click();
    await expect(page.getByTestId("place-card")).toContainText("Gamma story.");
    const bar = page.getByTestId("now-playing");
    await expect(bar).toContainText("Now playing: Gate Alpha");
    const audio = page.locator("audio");
    await bar.getByRole("button", { name: "Pause", exact: true }).click();
    await expect.poll(() => playing(audio)).toBe(false);
    expect(await srcEnds(audio, "a.wav")).toBe(true);
    await bar.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => playing(audio)).toBe(true);
    // the new card's own Listen still switches to its piece, and the bar follows
    await page.getByTestId("place-card").getByRole("button", { name: "Listen", exact: true }).click();
    await expect(bar).toContainText("Now playing: Plain Gamma");
  });

  test("the bar stays when the selected place has no audio", async ({ page }) => {
    await startAlpha(page);
    await page.getByRole("button", { name: "Silent Hotel", exact: true }).click();
    await expect(page.getByTestId("place-card")).toContainText("Hotel story without audio.");
    await expect(page.getByTestId("place-card")).toContainText("Audio not ready");
    const bar = page.getByTestId("now-playing");
    await expect(bar).toContainText("Now playing: Gate Alpha");
    await bar.getByRole("button", { name: "Pause", exact: true }).click();
    await expect.poll(() => playing(page.locator("audio"))).toBe(false);
  });

  test("a card opened for the piece that is already playing shows Pause at once", async ({ page }) => {
    await startAlpha(page);
    await page.getByRole("button", { name: "Plain Gamma", exact: true }).click();
    await page.getByTestId("nearby-item").first().click(); // back to Alpha, whose piece is still playing
    await expect(page.getByTestId("place-card")).toContainText("Alpha story with real audio");
    await expect(page.getByTestId("place-card").getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  });
});

test.describe("walk mode while standing at a place", () => {
  test.use({ geolocation: geo(north(A, -20), A.lng), permissions: ["geolocation"] });

  test("turning walk mode on inside the place plays its top piece", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("place-card")).toContainText("Alpha story with real audio");
    await expect(page.getByTestId("place-card").getByRole("button", { name: "Listen", exact: true })).toBeVisible();
    const audio = page.locator("audio");
    expect(await playing(audio)).toBe(false);
    await walkToggle(page).click();
    await expect.poll(() => playing(audio)).toBe(true);
    expect(await srcEnds(audio, "a.wav")).toBe(true);
  });
});

test.describe("walk mode with no place nearby", () => {
  test.use({ geolocation: geo(north(A, -600), A.lng), permissions: ["geolocation"] });

  test("the element unlocked at the tap is the one that plays when a place is reached", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.locator(".maplibregl-canvas")).toBeVisible();
    await expect(page.getByTestId("place-card")).toHaveCount(0);
    await walkToggle(page).click();
    await mark(page);
    await context.setGeolocation(geo(north(A, -20), A.lng));
    const audio = page.locator("audio");
    await expect(page.getByTestId("place-card")).toContainText("Gate Alpha");
    await expect.poll(() => playing(audio)).toBe(true);
    expect(await srcEnds(audio, "a.wav")).toBe(true);
    expect(await marked(page)).toEqual({ count: 1, mark: "tap-time" });
  });
});

test.describe("walk mode", () => {
  test.use({ geolocation: geo(north(A, -280), A.lng), permissions: ["geolocation"] });

  test("moving from 280 m to 20 m of A opens its card and plays its top piece", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByTestId("nearby-item").first()).toContainText("Gate Alpha");
    const toggle = walkToggle(page);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const audio = page.locator("audio");
    await page.waitForTimeout(500);
    expect(await playing(audio)).toBe(false); // not at the place yet
    await context.setGeolocation(geo(north(A, -20), A.lng));
    await expect(page.getByTestId("place-card")).toContainText("Gate Alpha");
    await expect.poll(() => playing(audio)).toBe(true);
  });

  test("walk mode is remembered after a reload", async ({ page }) => {
    await page.goto("/");
    await walkToggle(page).click();
    await page.reload();
    await expect(walkToggle(page)).toHaveAttribute("aria-pressed", "true");
    await walkToggle(page).click();
    await page.reload();
    await expect(walkToggle(page)).toHaveAttribute("aria-pressed", "false");
  });

  test("when the browser refuses automatic playback the card offers Tap to listen", async ({ page, context }) => {
    await page.addInitScript(() => {
      const real = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if ((window as unknown as { __blockPlay?: boolean }).__blockPlay) {
          return Promise.reject(new DOMException("blocked", "NotAllowedError"));
        }
        return real.call(this);
      };
      (window as unknown as { __blockPlay?: boolean }).__blockPlay = true;
    });
    await page.goto("/");
    await expect(page.getByTestId("nearby-item").first()).toContainText("Gate Alpha");
    await walkToggle(page).click();
    await context.setGeolocation(geo(north(A, -20), A.lng));
    const tap = page.getByRole("button", { name: "Tap to listen" });
    await expect(tap).toBeVisible();
    await page.evaluate(() => ((window as unknown as { __blockPlay?: boolean }).__blockPlay = false));
    await tap.click();
    await expect.poll(() => playing(page.locator("audio"))).toBe(true);
    await expect(tap).toBeHidden();
  });
});

test.describe("walk mode between two places", () => {
  test.use({ geolocation: geo(north(E, -200), E.lng), permissions: ["geolocation"] });

  test("a piece that is playing finishes before the next place's top piece starts", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByTestId("nearby-item").first()).toContainText("Hall Echo");
    await walkToggle(page).click();
    const audio = page.locator("audio");
    await context.setGeolocation(geo(north(E, -20), E.lng));
    await expect.poll(() => playing(audio)).toBe(true);
    expect(await srcEnds(audio, "e.wav")).toBe(true);
    await context.setGeolocation(geo(north(F, -20), F.lng));
    await expect(page.getByTestId("place-card")).toContainText("Hall Foxtrot");
    // the Echo piece is still the one playing
    expect(await srcEnds(audio, "e.wav")).toBe(true);
    expect(await playing(audio)).toBe(true);
    await expect.poll(() => srcEnds(audio, "f.wav"), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => playing(audio)).toBe(true);
  });
});

test.describe("walk mode from one place to the next", () => {
  test.use({ geolocation: geo(north(E, -200), E.lng), permissions: ["geolocation"] });

  test("after the first piece ends the next place's piece plays on the same element", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByTestId("nearby-item").first()).toContainText("Hall Echo");
    await walkToggle(page).click();
    await mark(page);
    const audio = page.locator("audio");
    await context.setGeolocation(geo(north(E, -20), E.lng));
    await expect.poll(() => playing(audio)).toBe(true);
    expect(await srcEnds(audio, "e.wav")).toBe(true);
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.ended), { timeout: 20_000 }).toBe(true);
    await context.setGeolocation(geo(north(F, -20), F.lng));
    await expect(page.getByTestId("place-card")).toContainText("Hall Foxtrot");
    await expect.poll(() => srcEnds(audio, "f.wav")).toBe(true);
    await expect.poll(() => playing(audio)).toBe(true);
    expect(await marked(page)).toEqual({ count: 1, mark: "tap-time" });
  });
});

test.describe("overlapping places", () => {
  test.use({ geolocation: geo(north(C, -40), C.lng), permissions: ["geolocation"] });

  test("the surfaced card does not flip for a few metres but does for a real change", async ({ page, context }) => {
    await page.goto("/");
    const card = page.getByTestId("place-card");
    await expect(card.getByRole("heading")).toHaveText("Gate Charlie");
    // 25 m north of Charlie: Delta (15 m away) is nearer than Charlie (25 m away) by only 10 m
    await context.setGeolocation(geo(north(C, 25), C.lng));
    await expect(page.getByTestId("nearby-item").first()).toContainText("Han Delta");
    await expect(card.getByRole("heading")).toHaveText("Gate Charlie");
    // 36 m north: Delta is 4 m away and Charlie 36 m, a difference of more than 15 m
    await context.setGeolocation(geo(north(C, 36), C.lng));
    await expect(card.getByRole("heading")).toHaveText("Han Delta");
  });
});

test.describe("visits", () => {
  test.use({ geolocation: geo(north(A, -20), A.lng, 10), permissions: ["geolocation"] });

  async function visitCount(handle: string): Promise<number> {
    const svc = asService();
    const { data: profile } = await svc.from("profiles").select("id").eq("handle", handle).single();
    const { count } = await svc.from("visits").select("*", { count: "exact", head: true }).eq("user_id", profile!.id);
    return count ?? 0;
  }

  test("a signed-in user at 20 m with accuracy 10 m sees Visited, and it is remembered next session", async ({ page, context }) => {
    const id = `${run}${++n}`;
    const handle = `lv_${id}`.slice(0, 20);
    await signInWithHandle(page, `listen-${id}@test.local`, handle, "/");
    const card = page.getByTestId("place-card");
    await expect(card).toContainText("Alpha story with real audio");
    await expect(card.getByTestId("visited")).toHaveText("Visited");
    expect(await visitCount(handle)).toBe(1);
    // a later session with a poor fix still shows the earlier visit
    await context.setGeolocation(geo(north(A, -20), A.lng, 200));
    await page.reload();
    await expect(page.getByTestId("place-card")).toContainText("Alpha story with real audio");
    await expect(page.getByTestId("place-card").getByTestId("visited")).toHaveText("Visited");
  });

  test("accuracy 200 m never shows Visited and records nothing", async ({ page, context }) => {
    const id = `${run}${++n}`;
    const handle = `lv_${id}`.slice(0, 20);
    await context.setGeolocation(geo(north(A, -20), A.lng, 200));
    await signInWithHandle(page, `listen-${id}@test.local`, handle, "/");
    await expect(page.getByTestId("place-card")).toContainText("Alpha story with real audio");
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("visited")).toHaveCount(0);
    expect(await visitCount(handle)).toBe(0);
  });

  test("a signed-out user never sees Visited", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("place-card")).toContainText("Alpha story with real audio");
    await page.waitForTimeout(1000);
    await expect(page.getByTestId("visited")).toHaveCount(0);
  });
});
