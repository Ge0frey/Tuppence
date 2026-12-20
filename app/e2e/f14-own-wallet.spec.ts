// F14 on testnet: a vendor starts and runs a wall with their own wallet, and a donor
// funds it with theirs. The browser extension is a stand-in (wallet-standin.ts); the
// app's wallet kit code and every transaction are real.
import { readFileSync } from "node:fs";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { expect, test, type Page } from "@playwright/test";
import { Client as TokenClient } from "../src/contracts/demo_token";
import { Client as WallClient } from "../src/contracts/wall";
import { EXPLORER_TX, setMeals, shot, tabCodeFromPoster } from "./helpers";
import { installWalletStandIn } from "./wallet-standin";

const net = JSON.parse(readFileSync(new URL("../src/config/testnet.json", import.meta.url), "utf8"));
const opts = { rpcUrl: net.rpcUrl, networkPassphrase: net.networkPassphrase };
const balanceOf = async (id: string) => (await new TokenClient({ ...opts, contractId: net.demoTokenId }).balance({ id })).result;

/** Opens the wallet kit's picker from `button` and picks the extension. */
async function pickWallet(page: Page, button: string | RegExp) {
  await page.getByRole("button", { name: button }).first().click();
  await page.getByText("Varial", { exact: true }).first().click({ timeout: 30_000 });
}

test("F14: own wallets start, fund and redeem on testnet", async ({ browser, baseURL }) => {
  test.setTimeout(10 * 60_000);
  const vendor = Keypair.random();
  const donor = Keypair.random();

  // A wallet set to another network is refused before anything is signed.
  const wrongCtx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  await installWalletStandIn(wrongCtx, Keypair.random(), Networks.PUBLIC);
  const wrong = await wrongCtx.newPage();
  await wrong.goto("/new");
  await pickWallet(wrong, "Use my own wallet");
  await expect(wrong.getByText("Your wallet is set to another network. Switch it to Testnet, then connect again.")).toBeVisible();
  await expect(wrong.getByRole("button", { name: "Use a demo wallet" })).toBeVisible();
  await wrongCtx.close();

  // The vendor starts a wall with their own wallet (a new account: Friendbot funds it).
  const vCtx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const v = await installWalletStandIn(vCtx, vendor, net.networkPassphrase);
  const vp = await vCtx.newPage();
  await vp.goto("/new");
  await expect(vp.getByRole("button", { name: "Create demo wallet" })).toBeVisible();
  await pickWallet(vp, "Use my own wallet");
  await expect(vp.getByText("Your wallet (Varial), on testnet")).toBeVisible({ timeout: 60_000 });
  await expect(vp.locator(".wallet-addr .mono")).toContainText(vendor.publicKey().slice(0, 4));
  await shot(vp, "f14-sc2-own-wallet-390");
  await vp.getByLabel("Wall name").fill(`F14 ${Date.now().toString(36)}`);
  await vp.getByRole("button", { name: "Create wall" }).click();
  await expect(vp.getByText("Wall deployed")).toBeVisible({ timeout: 120_000 });
  expect(v.signed).toBe(1);
  await vp.getByRole("button", { name: "Open your console" }).click();
  const wall = vp.url().split("/").pop()!;
  const cfg = (await new WallClient({ ...opts, contractId: wall }).config()).result;
  expect(cfg.vendor).toBe(vendor.publicKey());
  await expect(vp.getByText("Your wallet (Varial) is this wall’s vendor; it asks you to approve each action.")).toBeVisible({ timeout: 30_000 });
  expect(await vp.evaluate(() => localStorage.getItem("tuppence.vendor.secret"))).toBeNull(); // no key kept here

  // The donor funds with their own wallet: it starts empty, tops up from the faucet, funds 2.
  const dCtx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  const d = await installWalletStandIn(dCtx, donor, net.networkPassphrase);
  const dp = await dCtx.newPage();
  await dp.goto(`/w/${wall}`);
  await pickWallet(dp, "Use my own wallet");
  await expect(dp.locator(".own-wallet")).toContainText("Your wallet (Varial), on testnet", { timeout: 60_000 });
  await expect(dp.locator(".own-wallet")).toContainText("balance 0 demo dollars");
  await dp.getByRole("button", { name: "Top up" }).click();
  await expect(dp.locator(".own-wallet")).toContainText("balance 100 demo dollars", { timeout: 120_000 });
  await setMeals(dp, 2);
  d.decline = true;
  await dp.getByRole("button", { name: "Fund 2 meals" }).click();
  await expect(dp.getByText("You declined in your wallet. Nothing was sent.")).toBeVisible({ timeout: 60_000 });
  await shot(dp, "f14-sc6-declined");
  d.decline = false;
  await dp.getByRole("button", { name: "Retry" }).click();
  await dp.getByRole("button", { name: "Fund 2 meals" }).click();
  await expect(dp.getByText("2 meals funded")).toBeVisible({ timeout: 120_000 });
  await expect(dp.locator(".fund-msg--ok .txlink")).toHaveAttribute("href", EXPLORER_TX);
  await shot(dp, "f14-sc6-own-wallet-funded");
  expect(d.signed).toBe(2); // the faucet and the funding
  const view = (await new WallClient({ ...opts, contractId: wall }).poster_view({ poster: 1 })).result;
  expect(view.fundings.map((f) => f.donor)).toEqual([donor.publicKey()]);

  // The vendor redeems tab 1 with their wallet; the payout reaches the wallet's address.
  const tab1 = await tabCodeFromPoster(dp, wall, 1);
  const before = await balanceOf(vendor.publicKey());
  await vp.goto(`/v/${wall}/scan`);
  await expect(vp.getByText("Your wallet (Varial) is this wall’s vendor: approve each redemption in it.")).toBeVisible({ timeout: 30_000 });
  await vp.getByLabel("Or type the code").fill(tab1);
  await vp.getByRole("button", { name: "Check" }).click();
  await expect(vp.getByRole("article", { name: "Tab read" })).toContainText("Funded, not redeemed", { timeout: 30_000 });
  await vp.getByRole("button", { name: "Redeem" }).click();
  await expect(vp.getByText("Serve the meal.", { exact: true })).toBeVisible({ timeout: 120_000 });
  expect(v.signed).toBe(2);
  expect((await balanceOf(vendor.publicKey())) - before).toBe(cfg.meal_price);
  await shot(vp, "f14-sc4-own-wallet-redeemed-390");

  // Another browser runs the console by connecting the vendor's wallet; a donor's wallet is refused.
  const otherCtx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  await installWalletStandIn(otherCtx, vendor, net.networkPassphrase);
  const op = await otherCtx.newPage();
  await op.goto(`/v/${wall}`);
  await expect(op.getByText("This browser doesn’t hold the vendor key for this wall.")).toBeVisible({ timeout: 30_000 });
  await pickWallet(op, "Connect it");
  await expect(op.getByText("Your wallet (Varial) is this wall’s vendor; it asks you to approve each action.")).toBeVisible({ timeout: 30_000 });
  await dp.goto(`/v/${wall}`);
  await pickWallet(dp, "Connect it");
  await expect(dp.getByText(/That wallet \(G[A-Z0-9]{3}…[A-Z0-9]{4}\) isn’t this wall’s vendor\./)).toBeVisible({ timeout: 30_000 });
  await shot(dp, "f14-sc3-not-vendor");

  // Disconnect returns the donor to the choice of wallets.
  await dp.goto(`/w/${wall}`);
  await expect(dp.locator(".own-wallet")).toContainText("Your wallet (Varial)", { timeout: 60_000 });
  await dp.getByRole("button", { name: "Disconnect" }).click();
  await expect(dp.getByRole("button", { name: "Get demo wallet" })).toBeVisible();
  await expect(dp.getByRole("button", { name: "Use my own wallet" })).toBeVisible();
  for (const c of [vCtx, dCtx, otherCtx]) await c.close();
});
