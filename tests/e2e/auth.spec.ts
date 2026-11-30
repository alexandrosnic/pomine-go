import { expect, test, type Page } from "@playwright/test";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const run = Date.now().toString(36);

// Test users use the @test.local domain so resetDb() in other specs cleans them up.
async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/auth/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  const link = await magicLink(email);
  await page.goto(link);
}

async function magicLink(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
      const m = /https?:\/\/[^\s"'<>]*\/auth\/callback\?[^\s"'<>]*token_hash=[^\s"'<>]*/.exec(`${msg.Text}\n${msg.HTML}`);
      if (m) return m[0].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no magic link for ${email}`);
}

test("a new user signs in, must tick both boxes, then returns to next", async ({ page }) => {
  await signIn(page, `new-${run}@test.local`, "/place/example");
  await expect(page).toHaveURL(/\/auth\/welcome/);

  await page.getByLabel("Handle").fill(`walker_${run}`.slice(0, 20));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("form-error")).toContainText(/16 or older|terms/i);
  await expect(page).toHaveURL(/\/auth\/welcome/);

  await page.getByLabel("I am 16 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("form-error")).toContainText(/terms/i);

  await page.getByLabel("I accept the terms of use").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/place\/example$/);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByTestId("auth-handle")).toHaveText(`walker_${run}`.slice(0, 20));
});

test("reserved and invalid handles are rejected", async ({ page }) => {
  await signIn(page, `rej-${run}@test.local`, "/");
  await expect(page).toHaveURL(/\/auth\/welcome/);
  await page.getByLabel("I am 16 or older").check();
  await page.getByLabel("I accept the terms of use").check();

  await page.getByLabel("Handle").fill("Guide");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("form-error")).toContainText("already taken");

  await page.getByLabel("Handle").fill("ab");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("form-error")).toContainText("3 to 20");
  await expect(page).toHaveURL(/\/auth\/welcome/);
});

test("a signed-out visitor to /add/place is sent to sign-in and returned afterwards", async ({ page }) => {
  await page.goto("/add/place");
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=%2Fadd%2Fplace/);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

  const email = `back-${run}@test.local`;
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await page.goto(await magicLink(email));
  await expect(page).toHaveURL(/\/auth\/welcome\?next=%2Fadd%2Fplace/);
  await page.getByLabel("Handle").fill(`back_${run}`.slice(0, 20));
  await page.getByLabel("I am 16 or older").check();
  await page.getByLabel("I accept the terms of use").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/add\/place$/);
  await expect(page.getByRole("heading", { name: "Add a place" })).toBeVisible();
});

test("the link works in a different browser from the one that requested it", async ({ page, browser }) => {
  const email = `other-${run}@test.local`;
  await page.goto("/auth/sign-in?next=%2Fadd%2Fplace");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  const link = await magicLink(email);

  const other = await browser.newContext({ baseURL: "http://localhost:3000" });
  const page2 = await other.newPage();
  await page2.goto(link);
  await expect(page2).toHaveURL(/\/auth\/welcome\?next=%2Fadd%2Fplace/);
  await expect(page2.getByLabel("Handle")).toBeVisible();
  await other.close();
});
