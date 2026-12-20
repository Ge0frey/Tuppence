// Edge cases on testnet: a reload mid-transaction resumes the pending hash (SC2, SC6,
// SC4); a double tap on Redeem sends one transaction; a slow confirmation says
// "Still waiting" with the transaction's link, then finishes.
import { expect, test, type Page } from "@playwright/test";
import { EXPLORER_TX, RPC, donorWallet, fund, setMeals, shot, startWall, tabCodeFromPoster } from "./helpers";

const pendingHash = (page: Page) => page.waitForFunction(() => JSON.parse(sessionStorage.getItem("tuppence.pending") ?? "null")?.hash as string | undefined, null, { timeout: 60_000 }).then((h) => h.jsonValue());

/** Counts the transactions the page sends to the RPC. */
function countSends(page: Page) {
  const sent = { n: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && /"method"\s*:\s*"sendTransaction"/.test(r.postData() ?? "")) sent.n++;
  });
  return sent;
}

/** Answers getTransaction with NOT_FOUND for `ms` after the first ask, as a slow ledger would. */
async function slowConfirmations(page: Page, ms: number) {
  let first = 0;
  await page.route(RPC, async (route) => {
    const body = route.request().postData() ?? "";
    if (!/"method"\s*:\s*"getTransaction"/.test(body)) return route.continue();
    first ||= Date.now();
    const res = await route.fetch();
    if (Date.now() - first > ms) return route.fulfill({ response: res });
    const json = await res.json();
    const r = json.result ?? {};
    json.result = { status: "NOT_FOUND", latestLedger: r.latestLedger, latestLedgerCloseTime: r.latestLedgerCloseTime, oldestLedger: r.oldestLedger, oldestLedgerCloseTime: r.oldestLedgerCloseTime };
    return route.fulfill({ response: res, json });
  });
}

async function check(page: Page, code: string) {
  await page.getByLabel("Or type the code").fill(code);
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("article", { name: "Tab read" })).toContainText("Funded, not redeemed", { timeout: 30_000 });
}

test("reload mid-transaction resumes the pending hash on SC2, SC6 and SC4", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  // SC2: the page reloads while the wall deploys; it still ends on "Wall deployed".
  const name = `Reload ${Date.now().toString(36)}`;
  await page.goto("/new");
  await page.getByRole("button", { name: "Create demo wallet" }).click();
  await expect(page.getByText("Demo wallet, testnet only")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Wall name").fill(name);
  await page.getByRole("button", { name: "Create wall" }).click();
  const deployHash = await pendingHash(page);
  await page.reload();
  await expect(page.getByText(`Deploying ${name}: confirmed.`)).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".pending-tx .txlink")).toHaveAttribute("href", new RegExp(`${deployHash}$`));
  await expect(page.getByText("Wall deployed")).toBeVisible();
  await page.getByRole("button", { name: "Open your console" }).click();
  await expect(page).toHaveURL(/\/v\/C[A-Z0-9]{55}$/);
  const wall = page.url().split("/").pop()!;

  // SC6: the page reloads while 2 meals fund; the banner follows them to the ledger.
  await donorWallet(page, wall);
  await setMeals(page, 2);
  await page.getByRole("button", { name: "Fund 2 meals" }).click();
  const fundHash = await pendingHash(page);
  await page.reload();
  if (await page.getByText("Funding 2 meals was sent before the page reloaded.").isVisible().catch(() => false)) await shot(page, "hardening-sc6-resumed-waiting");
  await expect(page.getByText("Funding 2 meals: confirmed.")).toBeVisible({ timeout: 120_000 });
  await shot(page, "hardening-sc6-resumed-confirmed");
  await expect(page.locator(".pending-tx .txlink")).toHaveAttribute("href", new RegExp(`${fundHash}$`));
  await expect(page.locator(".selvage > div").first()).toContainText("2", { timeout: 30_000 });

  // SC4: the page reloads mid-redemption; the tab then reads as already redeemed.
  const tab1 = await tabCodeFromPoster(page, wall, 1);
  await page.goto(`/v/${wall}/scan`);
  await check(page, tab1);
  await page.getByRole("button", { name: "Redeem" }).click();
  const redeemHash = await pendingHash(page);
  await page.reload();
  await expect(page.getByText(`Redeeming tab ${tab1}: confirmed.`)).toBeVisible({ timeout: 120_000 });
  await shot(page, "hardening-sc4-resumed-confirmed");
  await expect(page.locator(".pending-tx .txlink")).toHaveAttribute("href", new RegExp(`${redeemHash}$`));
  await page.getByLabel("Or type the code").fill(tab1);
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("Already redeemed today. Don’t serve from this tab.")).toBeVisible({ timeout: 30_000 });
  // The banner belongs to that one reload: it's gone on the next visit.
  await page.goto(`/v/${wall}/scan`);
  await expect(page.locator(".pending-tx")).toHaveCount(0);
});

test("a double tap on Redeem sends one transaction; a slow ledger shows Still waiting", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const wall = await startWall(page, { name: `Taps ${Date.now().toString(36)}` });
  await donorWallet(page, wall);
  await fund(page, 2);
  const [tab1, tab2] = [await tabCodeFromPoster(page, wall, 1), await tabCodeFromPoster(page, wall, 2)];

  // Double tap: one transaction, one payout.
  const sent = countSends(page);
  await page.goto(`/v/${wall}/scan`);
  await check(page, tab1);
  await page.getByRole("button", { name: "Redeem" }).dblclick();
  await expect(page.getByText("Serve the meal.", { exact: true })).toBeVisible({ timeout: 120_000 });
  await page.waitForTimeout(2_000);
  expect(sent.n).toBe(1);

  // A slow ledger on SC4: Still waiting with the link after 30 s, then the result.
  await slowConfirmations(page, 40_000);
  await page.goto(`/v/${wall}/scan`);
  await check(page, tab2);
  await page.getByRole("button", { name: "Redeem" }).click();
  await expect(page.getByText("Still waiting.")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".msg-later .txlink")).toHaveAttribute("href", EXPLORER_TX);
  await expect(page.getByText("Serve the meal.", { exact: true })).toBeVisible({ timeout: 120_000 });
  await page.unroute(RPC);

  // And on SC6.
  await slowConfirmations(page, 40_000);
  await page.goto(`/w/${wall}`);
  await expect(page.getByText(/balance \d+ demo dollars/)).toBeVisible({ timeout: 60_000 });
  await setMeals(page, 1);
  await page.getByRole("button", { name: "Fund 1 meal" }).click();
  await expect(page.getByText("Still waiting.")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".msg-later .txlink")).toHaveAttribute("href", EXPLORER_TX);
  await expect(page.getByText("1 meal funded")).toBeVisible({ timeout: 120_000 });
});
