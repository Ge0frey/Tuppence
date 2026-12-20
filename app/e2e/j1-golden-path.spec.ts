// J1, the golden path, on Stellar testnet: a vendor on a phone-sized page and a
// donor on a laptop-sized page run one wall end to end. The vendor's browser has
// a fake camera that shows tab 2's QR (its URL read from the poster preview), so
// the scan goes through the real camera and QR decoder; a phone's camera is
// still checked by hand.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { cameraArgs, writeQrVideo } from "./fake-camera";
import { EXPLORER_TX, shot } from "./helpers";

test("J1: start a wall, fund 3 meals, print, redeem tab 2, mirror updates, second scan refused", async ({ browser, baseURL }) => {
  const video = join(mkdtempSync(join(tmpdir(), "tuppence-cam-")), "camera.y4m");
  writeQrVideo(video, null);
  const phone = await chromium.launch({ channel: "chrome", args: cameraArgs(video) });
  const vendorCtx = await phone.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ["camera"] });
  const donorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const vendor = await vendorCtx.newPage();
  const donor = await donorCtx.newPage();
  const wallName = `J1 ${Date.now().toString(36)}`;

  // 1. SC1 → SC2: a vendor wallet from Friendbot, defaults filled in, the factory deploys the wall (F1, F7).
  await vendor.goto("/");
  await vendor.getByRole("link", { name: "Start a demo wall" }).first().click();
  await expect(vendor).toHaveURL(/\/new$/);
  await vendor.getByRole("button", { name: "Create demo wallet" }).click();
  await expect(vendor.getByText("Demo wallet, testnet only")).toBeVisible({ timeout: 60_000 });
  await expect(vendor.getByLabel("Meal price")).toHaveValue("5");
  await expect(vendor.getByLabel("Daily cap")).toHaveValue("20");
  await vendor.getByLabel("Wall name").fill(wallName);
  await vendor.getByRole("button", { name: "Create wall" }).click();
  await expect(vendor.getByText("Wall deployed")).toBeVisible({ timeout: 120_000 });
  await expect(vendor.locator(".wallet-box--done .txlink").last()).toHaveAttribute("href", EXPLORER_TX);
  await shot(vendor, "j1-sc2-success-390");
  await vendor.getByRole("button", { name: "Open your console" }).click();
  await expect(vendor).toHaveURL(/\/v\/C[A-Z0-9]{55}$/);
  const wall = vendor.url().split("/").pop()!;
  await expect(vendor.getByText("No meals funded yet. Share your donor link")).toBeVisible();
  await shot(vendor, "j1-sc3-empty-390");

  // 2. Laptop: the landing's latest walls → SC6 with an empty poster.
  await donor.goto("/");
  await donor.getByRole("link", { name: wallName }).click();
  await expect(donor).toHaveURL(new RegExp(`/w/${wall}$`));
  await expect(donor.getByText("Be the first to fund a meal here")).toBeVisible();

  // 3. Demo wallet with 100 demo dollars, fund 3 meals: slots 1–3 are "yours", with a tx link (F2, F7, F8).
  await donor.getByRole("button", { name: "Get demo wallet" }).click();
  await expect(donor.getByText(/balance 100 demo dollars/)).toBeVisible({ timeout: 120_000 });
  await donor.getByLabel(/Your name/).fill("Ana");
  await donor.getByLabel(/A note for the tab/).fill("Enjoy, from Lisbon");
  await donor.getByRole("button", { name: "Fund 3 meals" }).click();
  await expect(donor.getByText("3 meals funded")).toBeVisible({ timeout: 120_000 });
  await expect(donor.locator(".fund-msg--ok .txlink")).toHaveAttribute("href", EXPLORER_TX);
  for (const n of [1, 2, 3]) {
    await expect(donor.getByRole("button", { name: `Slot ${n}, yours, funded by Ana, waiting` })).toBeVisible({ timeout: 15_000 });
  }
  await expect(donor.getByText(/balance 85 demo dollars/)).toBeVisible();
  await shot(donor, "j1-sc6-funded-1440");

  // 4. Print poster → SC5: three tabs will print; the PDF downloads (F3).
  const poster = await donorCtx.newPage();
  await poster.goto(`/w/${wall}/poster/1`);
  await expect(poster.getByText("tabs will print")).toBeVisible();
  await expect(poster.locator(".print-fig")).toHaveText("3");
  const code = (await poster.locator('.paper-grid [data-slot="2"] .slot-code').textContent())!.trim();
  expect(code).toMatch(/^1-2-[ACDEFHJKMNPQRTUVWXY3479]$/);
  const tabUrl = await poster.locator('.paper-grid [data-slot="2"] .slot-qr').getAttribute("data-text");
  expect(tabUrl).toMatch(new RegExp(`/t/${wall}/1/2\\?c=${code.slice(-1)}$`));
  writeQrVideo(video, tabUrl!);
  const [download] = await Promise.all([poster.waitForEvent("download"), poster.getByRole("button", { name: "Download PDF" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^tuppence-j1-[a-z0-9]+-poster-1\.pdf$/);
  await expect(poster.getByText(/^Downloaded tuppence-/)).toBeVisible();
  await shot(poster, "j1-sc5-downloaded-1440");

  // 5. Phone: SC3 → Scan a tab → the camera reads tab 2 → card: poster 1, slot 2, funded, 5 demo dollars (F4).
  await vendor.reload();
  await vendor.getByRole("button", { name: "Scan a tab" }).click();
  await expect(vendor).toHaveURL(new RegExp(`/v/${wall}/scan$`));
  const card = vendor.getByRole("article", { name: "Tab read" });
  await expect(card).toContainText("Poster 1 · slot 2");
  await expect(card).toContainText("Funded, not redeemed");
  await expect(card).toContainText("5 demo dollars");

  // 6. Redeem: the contract checks signer, bit and cap, pays the vendor; success with a tx link within 10 s (F4.1, F6, F8).
  const tapped = Date.now();
  await vendor.getByRole("button", { name: "Redeem" }).click();
  await expect(vendor.getByText("Serve the meal.", { exact: true })).toBeVisible({ timeout: 120_000 });
  const redeemedAt = Date.now();
  console.log(`redeem confirmed ${redeemedAt - tapped} ms after the tap`);
  expect(redeemedAt - tapped).toBeLessThanOrEqual(10_000);
  await expect(vendor.getByText("Paid 5 demo dollars. Poster 1, slot 2. Serve the meal.")).toBeVisible();
  await expect(vendor.locator(".verdict--ok .txlink")).toHaveAttribute("href", EXPLORER_TX);
  const redeemTx = (await vendor.locator(".verdict--ok .txlink").getAttribute("href"))!;

  // 7. Within about 10 s, SC6 shows slot 2 "redeemed today" without a reload (F5).
  await expect(donor.getByRole("button", { name: "Slot 2, redeemed today" })).toBeVisible({ timeout: 12_000 });
  const mirrorMs = Date.now() - redeemedAt;
  console.log(`mirror updated ${mirrorMs} ms after the redemption confirmed`);
  expect(mirrorMs).toBeLessThanOrEqual(10_000);
  // Its detail links the same redemption tx, found in the wall's events (F5.1, F8.1).
  await donor.getByRole("button", { name: "Slot 2, redeemed today" }).click();
  await expect(donor.locator(".slot-detail")).toContainText("Slot 2 · redeemed today");
  await expect(donor.locator(".slot-detail .txlink").first()).toHaveAttribute("href", redeemTx, { timeout: 20_000 });
  await expect(donor.locator(".slot-detail .txlink")).toHaveCount(2); // the redemption and the funding
  await shot(donor, "j1-sc6-redeemed-1440");

  // 8. Back at the camera after 4 s, tab 2 is still in view: scanned again, refused (F6.1).
  await expect(vendor.getByText("Don’t serve.", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(vendor.getByText("Already redeemed today. Don’t serve from this tab.")).toBeVisible();

  // A typed code with the wrong check letter is refused before any network call (F4.2).
  // The fake camera reads its file when the camera starts: blank it, then restart the camera,
  // or tab 2 (still in view) is read again and refused again while the code is typed.
  writeQrVideo(video, null);
  await vendor.getByRole("button", { name: "Next tab" }).click();
  await vendor.reload();
  await expect(vendor.getByLabel("Or type the code")).toBeVisible();
  const wrong = `1-2-${code.endsWith("A") ? "C" : "A"}`;
  await vendor.getByLabel("Or type the code").fill(wrong);
  await vendor.getByRole("button", { name: "Check" }).click();
  await expect(vendor.getByText("Check the code: the last letter doesn’t match")).toBeVisible({ timeout: 1_000 });
  await expect(vendor.getByRole("progressbar")).toHaveCount(0);

  // End state: the wall holds 10 for slots 1 and 3; the vendor was paid 5; SC3 shows 1 of 20.
  await vendor.goto(`/v/${wall}`);
  await expect(vendor.locator(".today-fig")).toHaveText("1", { timeout: 30_000 });
  await expect(vendor.getByText("of 20 today")).toBeVisible();
  await expect(vendor.locator(".console-stats")).toContainText("Paid to you5 demo dollars");
  await expect(vendor.locator(".console-stats")).toContainText("Wall balance10 demo dollars");
  await expect(vendor.getByRole("status").filter({ hasText: "Redeemed: poster 1, slot 2." })).toContainText("Paid 5 demo dollars.");
  await expect(vendor.locator(".banner--ok .txlink")).toHaveAttribute("href", redeemTx);
  await expect(vendor.locator(".recent .txlink")).toHaveAttribute("href", redeemTx, { timeout: 20_000 });
  await shot(vendor, "j1-sc3-after-390");

  await vendorCtx.close();
  await phone.close();
  await donorCtx.close();
});
