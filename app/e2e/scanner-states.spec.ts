// The scanner's refusals on testnet, read through a fake camera or typed: a QR
// that isn't a tab, another wall's tab (refused with no network call), an
// unfunded slot, the daily cap, and a browser with no camera.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { checkChar, tabUrl } from "../src/lib/tabcode";
import { cameraArgs, writeQrVideo } from "./fake-camera";
import { RPC, donorWallet, fund, shot, startWall, tabCodeFromPoster } from "./helpers";

const OTHER_WALL = "CD42DS2JTDR4N4LMOUTCFKO6PY7FE52GSYZ3OYAR4ONRFFSQREXNW3S7";

test("scanner states: not a tab, another wall, not funded, cap reached, no camera", async ({ browser, baseURL }) => {
  const video = join(mkdtempSync(join(tmpdir(), "tuppence-cam-")), "camera.y4m");
  writeQrVideo(video, null);
  const phone = await chromium.launch({ channel: "chrome", args: cameraArgs(video) });
  const ctx = await phone.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ["camera"] });
  const page = await ctx.newPage();

  // A wall with a daily cap of 1; this browser's donor wallet funds 3 meals.
  const wall = await startWall(page, { name: `Scan ${Date.now().toString(36)}`, cap: "1" });
  await donorWallet(page, wall);
  await fund(page, 3);
  const tab1 = await tabCodeFromPoster(page, wall, 1);
  const tab3 = await tabCodeFromPoster(page, wall, 3);
  const scan = `/v/${wall}/scan`;
  const camera = async (text: string | null) => {
    writeQrVideo(video, text);
    await page.goto(scan);
    if (!text) await expect(page.getByLabel("Or type the code")).toBeVisible({ timeout: 30_000 });
  };
  const typed = async (code: string) => {
    await page.getByLabel("Or type the code").fill(code);
    await page.getByRole("button", { name: "Check" }).click();
  };

  // The empty camera view.
  await camera(null);
  await expect(page.getByText("Point at a tab’s QR, or type its code")).toBeVisible({ timeout: 15_000 });
  await shot(page, "sc4-camera-390");

  // A QR that isn't a tab: a message, still on the camera.
  await camera("https://example.com/menu");
  await expect(page.getByText("That QR isn’t a Tuppence tab. Point at a tab, or type its code.")).toBeVisible({ timeout: 15_000 });
  await shot(page, "sc4-not-a-tab-390");

  // Another wall's tab: refused before any network call, the wall named.
  await camera(tabUrl(baseURL!, { wall: OTHER_WALL, poster: 1, slot: 1 }));
  await expect(page.getByText("Don’t serve.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("This tab is for another wall, CD42…W3S7. Don’t serve from this tab.")).toBeVisible();
  await shot(page, "sc4-other-wall-390");

  // An unfunded slot, typed.
  await camera(null);
  await typed(`1-30-${checkChar(wall, 1, 30)}`);
  await expect(page.getByText("This slot isn’t funded. Don’t serve from this tab.")).toBeVisible({ timeout: 30_000 });

  // Tab 1, typed: the card, then redeemed (the cap of 1 is used).
  await page.getByRole("button", { name: "Next tab" }).click();
  await typed(tab1);
  await expect(page.getByRole("article", { name: "Tab read" })).toContainText("Funded, not redeemed", { timeout: 30_000 });
  await shot(page, "sc4-card-390");
  await page.getByRole("button", { name: "Redeem" }).click();
  await expect(page.getByText("Serve the meal.", { exact: true })).toBeVisible({ timeout: 120_000 });
  await shot(page, "sc4-success-390");
  await expect(page.getByText("Back to the camera in")).toBeHidden({ timeout: 10_000 });

  // Tab 3 with the network down: "Can’t reach Stellar testnet." and Retry.
  await page.route(RPC, (r) => r.abort());
  await typed(tab3);
  await expect(page.getByText("Can’t reach Stellar testnet.")).toBeVisible({ timeout: 30_000 });
  await shot(page, "sc4-network-390");
  await page.unroute(RPC);

  // Retry: the cap is reached, refused before signing.
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Cap reached.", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Daily cap reached (1 of 1), resets 00:00 UTC")).toBeVisible();
  await shot(page, "sc4-cap-390");

  // The console agrees: 1 of 1 today.
  await page.goto(`/v/${wall}`);
  await expect(page.locator(".today-fig")).toHaveText("1", { timeout: 30_000 });
  await expect(page.getByText("of 1 today")).toBeVisible();

  // The console when testnet stops answering: paused after three failed refreshes, then Retry.
  await page.route(RPC, (r) => r.abort());
  await expect(page.getByText("Updates paused: can’t reach Stellar testnet.")).toBeVisible({ timeout: 60_000 });
  await shot(page, "sc3-paused-390");
  await page.unroute(RPC);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Updates paused: can’t reach Stellar testnet.")).toBeHidden({ timeout: 30_000 });

  // A browser with no camera: typed entry and how to allow the camera.
  const state = await ctx.storageState();
  const plain = await browser.newContext({ storageState: state, viewport: { width: 390, height: 844 }, isMobile: true });
  const noCam = await plain.newPage();
  await noCam.goto(scan);
  await expect(noCam.getByText("No camera here. Type the tab’s code instead.")).toBeVisible({ timeout: 30_000 });
  await expect(noCam.getByLabel("Or type the code")).toBeVisible();
  await shot(noCam, "sc4-no-camera-390");

  await plain.close();
  await ctx.close();
  await phone.close();
});

