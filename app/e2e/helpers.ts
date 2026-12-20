// Shared steps for the end-to-end tests. Every test runs against Stellar
// testnet from fresh browser profiles: wallets come from Friendbot or from the
// browser's other demo wallet, walls from the factory.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

export const EXPLORER_TX = /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/;
export const RPC = "**/soroban-testnet.stellar.org/**";
export const FRIENDBOT = "**/friendbot.stellar.org/**";

/** SC2: a vendor wallet (Friendbot, or this browser's donor wallet), then a wall. Returns its contract ID. */
export async function startWall(page: Page, o: { name: string; price?: string; cap?: string }): Promise<string> {
  await page.goto("/new");
  await page.getByRole("button", { name: "Create demo wallet" }).click();
  await expect(page.getByText("Demo wallet, testnet only")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Wall name").fill(o.name);
  if (o.price) await page.getByLabel("Meal price").fill(o.price);
  if (o.cap) await page.getByLabel("Daily cap").fill(o.cap);
  await page.getByRole("button", { name: "Create wall" }).click();
  await expect(page.getByText("Wall deployed")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Open your console" }).click();
  await expect(page).toHaveURL(/\/v\/C[A-Z0-9]{55}$/);
  return page.url().split("/").pop()!;
}

/** SC6: the donor's demo wallet with its 100 demo dollars. */
export async function donorWallet(page: Page, wall: string) {
  await page.goto(`/w/${wall}`);
  await page.getByRole("button", { name: "Get demo wallet" }).click();
  await expect(page.getByText(/balance 100 demo dollars/)).toBeVisible({ timeout: 120_000 });
}

/** SC6: sets the stepper to `meals` and funds them. */
export async function fund(page: Page, meals: number, o: { name?: string; note?: string } = {}) {
  await setMeals(page, meals);
  if (o.name !== undefined) await page.getByLabel(/Your name/).fill(o.name);
  if (o.note !== undefined) await page.getByLabel(/A note for the tab/).fill(o.note);
  await page.getByRole("button", { name: `Fund ${meals} ${meals === 1 ? "meal" : "meals"}` }).click();
  await expect(page.getByText(`${meals} ${meals === 1 ? "meal" : "meals"} funded`)).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".fund-msg--ok .txlink")).toHaveAttribute("href", EXPLORER_TX);
}

export async function setMeals(page: Page, meals: number) {
  const out = page.locator(".stepper-out");
  for (let i = 0; i < 12; i++) {
    const now = Number(await out.textContent());
    if (now === meals) return;
    await page.getByRole("button", { name: now < meals ? "One meal more" : "One meal fewer" }).click();
  }
  throw new Error(`stepper did not reach ${meals}`);
}

/** Reads a tab's typed code (`poster-slot-check`) from the poster preview. */
export async function tabCodeFromPoster(page: Page, wall: string, slot: number, poster = 1): Promise<string> {
  await page.goto(`/w/${wall}/poster/${poster}`);
  const code = page.locator(`.paper-grid [data-slot="${slot}"] .slot-code`);
  await expect(code).toBeVisible({ timeout: 30_000 });
  return (await code.textContent())!.trim();
}

/** Saves a screenshot for visual review when E2E_SHOTS_DIR is set. */
export async function shot(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}
