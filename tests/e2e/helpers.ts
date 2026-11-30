import { expect, type Page } from "@playwright/test";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

// Test users use the @test.local domain so resetDb() in other specs cleans them up.
export async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/auth/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  const link = await magicLink(email);
  await page.goto(link);
}

export async function magicLink(email: string): Promise<string> {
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

// Signs in through the local inbox and completes the welcome step, ending on `next`.
export async function signInWithHandle(page: Page, email: string, handle: string, next: string) {
  await signIn(page, email, next);
  await expect(page).toHaveURL(/\/auth\/welcome/);
  await page.getByLabel("Handle").fill(handle);
  await page.getByLabel("I am 16 or older").check();
  await page.getByLabel("I accept the terms of use").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`));
}
