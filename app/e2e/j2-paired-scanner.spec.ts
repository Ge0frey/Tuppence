// J2 on testnet (F11): the vendor pairs a counter phone from the console with a
// one-time QR; the phone redeems and the payout reaches the vendor; Revoke ends
// it: the phone shows it was revoked, and testnet refuses the key (NotAuthorized).
import { readFileSync } from "node:fs";
import { Keypair, contract } from "@stellar/stellar-sdk";
import { expect, test } from "@playwright/test";
import { Client as TokenClient } from "../src/contracts/demo_token";
import { Client as WallClient } from "../src/contracts/wall";
import { EXPLORER_TX, donorWallet, fund, shot, startWall, tabCodeFromPoster } from "./helpers";

const net = JSON.parse(readFileSync(new URL("../src/config/testnet.json", import.meta.url), "utf8"));
const opts = { rpcUrl: net.rpcUrl, networkPassphrase: net.networkPassphrase };
const balanceOf = async (id: string) => (await new TokenClient({ ...opts, contractId: net.demoTokenId }).balance({ id })).result;

test("J2: a paired phone redeems for the vendor until it is revoked", async ({ browser, baseURL }) => {
  test.setTimeout(10 * 60_000);

  // The vendor's laptop: a wall, and 4 meals funded by a donor.
  const laptop = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const page = await laptop.newPage();
  const wall = await startWall(page, { name: `J2 ${Date.now().toString(36)}` });
  await donorWallet(page, wall);
  await fund(page, 4);
  const tab1 = await tabCodeFromPoster(page, wall, 1);
  const tab2 = await tabCodeFromPoster(page, wall, 2);
  const vendorPub = Keypair.fromSecret((await page.evaluate(() => localStorage.getItem("tuppence.vendor.secret")))!).publicKey();

  // Pair a scanner: the QR is shown once, with the warning.
  await page.goto(`/v/${wall}`);
  const scanners = page.getByRole("region", { name: "Paired scanners" });
  await expect(scanners).toContainText("None. A paired phone can redeem up to your daily cap but never withdraw.", { timeout: 30_000 });
  await scanners.getByRole("button", { name: "Pair a scanner" }).click();
  await expect(scanners.getByText("Anyone with this QR can redeem up to your daily cap")).toBeVisible({ timeout: 120_000 });
  await expect(scanners.locator(".txlink")).toHaveAttribute("href", EXPLORER_TX);
  const pairUrl = (await scanners.locator(".pair-qr").getAttribute("data-text"))!;
  expect(new URL(pairUrl).pathname).toBe("/pair");
  expect(new URL(pairUrl).search).toBe(""); // the key travels in the fragment only
  await shot(page, "j2-sc3-pairing-qr");
  await scanners.getByRole("button", { name: "Done" }).click();
  await expect(scanners.locator(".pair-qr")).toHaveCount(0);
  await expect(scanners.locator(".scanner-list li")).toHaveCount(1, { timeout: 30_000 });

  // The counter phone opens the pairing link: paired, and the key leaves the address bar.
  const phoneCtx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phone = await phoneCtx.newPage();
  await phone.goto(pairUrl.replace(/^https?:\/\/[^/]+/, ""));
  await expect(phone.getByText(/This phone is a scanner for J2 /)).toBeVisible({ timeout: 30_000 });
  expect(new URL(phone.url()).hash).toBe("");
  await shot(phone, "j2-pair-390");
  await phone.getByRole("link", { name: "Open the scanner" }).click();
  await expect(phone.getByText("This phone is a paired scanner")).toBeVisible({ timeout: 30_000 });

  // The phone redeems tab 1; the payout reaches the vendor's own address.
  const before = await balanceOf(vendorPub);
  await phone.getByLabel("Or type the code").fill(tab1);
  await phone.getByRole("button", { name: "Check" }).click();
  await expect(phone.getByRole("article", { name: "Tab read" })).toContainText("Funded, not redeemed", { timeout: 30_000 });
  await phone.getByRole("button", { name: "Redeem" }).click();
  await expect(phone.getByText("Serve the meal.", { exact: true })).toBeVisible({ timeout: 120_000 });
  await shot(phone, "j2-sc4-scanner-redeemed-390");
  expect((await balanceOf(vendorPub)) - before).toBe(50_000_000n); // 5 demo dollars to the vendor
  const scannerSecret = (await phone.evaluate((w) => localStorage.getItem(`tuppence.scanner.${w}`), wall))!;

  // Revoke on the laptop.
  await page.reload();
  await scanners.getByRole("button", { name: /Revoke scanner/ }).click();
  await expect(scanners).toContainText("None. A paired phone can redeem up to your daily cap but never withdraw.", { timeout: 120_000 });

  // The phone learns it was revoked and can no longer redeem.
  await phone.goto(`/v/${wall}/scan`);
  await expect(phone.getByText("This phone’s scanner was revoked. Ask the vendor to pair it again.")).toBeVisible({ timeout: 30_000 });
  await phone.getByLabel("Or type the code").fill(tab2);
  await phone.getByRole("button", { name: "Check" }).click();
  await expect(phone.getByRole("article", { name: "Tab read" })).toContainText("Funded, not redeemed", { timeout: 30_000 });
  await expect(phone.getByRole("button", { name: "Redeem" })).toBeDisabled();
  await shot(phone, "j2-sc4-revoked-390");

  // And testnet itself refuses the revoked key: NotAuthorized (wall error 1).
  const scanner = Keypair.fromSecret(scannerSecret);
  const w = new WallClient({ ...opts, contractId: wall, publicKey: scanner.publicKey(), ...contract.basicNodeSigner(scanner, net.networkPassphrase) });
  let refusal = "";
  try {
    const at = await w.redeem({ by: scanner.publicKey(), poster: 1, slot: 1 });
    refusal = String((at.simulation as { error?: string } | undefined)?.error ?? "");
    if (!refusal) await at.signAndSend();
  } catch (e) {
    refusal = String((e as Error).message ?? e);
  }
  expect(refusal).toMatch(/Error\(Contract, #1\)/);

  await phoneCtx.close();
  await laptop.close();
});
