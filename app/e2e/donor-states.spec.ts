// The donor side on testnet: empty states, a donor wallet made by the vendor's
// wallet when Friendbot is unavailable (F7.2), a fresh window's demo wallet
// (F7.1), too few demo dollars and Top up (F2.3), and "yours" marked for
// exactly each donor's own slots (F5.2).
import { expect, test } from "@playwright/test";
import { FRIENDBOT, donorWallet, fund, setMeals, shot, startWall } from "./helpers";

test("donor states: empty wall, wallet fallback, fresh wallet in 15 s, Top up, yours per donor", async ({ browser }) => {
  const a = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const wall = await startWall(a, { name: `Donors ${Date.now().toString(36)}` });

  // Empty states on a new wall: console, donor view and poster.
  await expect(a.getByText("No meals funded yet. Share your donor link")).toBeVisible();
  await a.goto(`/w/${wall}/poster/1`);
  await expect(a.getByText("Nothing to print yet. Fund a meal first")).toBeVisible({ timeout: 30_000 });
  await expect(a.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  await shot(a, "sc5-empty-1440");
  await a.goto(`/w/${wall}`);
  await expect(a.getByText("Be the first to fund a meal here")).toBeVisible({ timeout: 30_000 });
  await shot(a, "sc6-empty-1440");

  // F7.2: Friendbot refuses; the vendor's wallet in this browser creates the donor's.
  let friendbotCalls = 0;
  await a.route(FRIENDBOT, (r) => {
    friendbotCalls++;
    return r.fulfill({ status: 429, body: "rate limited" });
  });
  await donorWallet(a, wall);
  expect(friendbotCalls).toBe(0); // never asked: the vendor's wallet had XLM to spare
  await a.unroute(FRIENDBOT);

  // F2.3: spend down to 10 demo dollars (10 + 8 meals at 5), then 3 meals are refused with Top up.
  await fund(a, 10, { name: "Ana", note: "First round" });
  await fund(a, 8);
  await expect(a.getByText(/balance 10 demo dollars/)).toBeVisible({ timeout: 30_000 });
  await setMeals(a, 3);
  await expect(a.getByText("Not enough demo dollars for 3 meals.")).toBeVisible();
  await expect(a.getByRole("button", { name: "Fund 3 meals" })).toBeDisabled();
  await shot(a, "sc6-topup-1440");
  await a.getByRole("button", { name: "Top up" }).click();
  await expect(a.getByText(/balance 110 demo dollars/)).toBeVisible({ timeout: 120_000 });
  await fund(a, 3);

  // F7.1: a fresh window gets a labeled testnet wallet with 100 demo dollars within 15 s.
  const b = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await b.goto(`/w/${wall}`);
  await expect(b.getByRole("button", { name: "Get demo wallet" })).toBeVisible({ timeout: 30_000 });
  const asked = Date.now();
  await b.getByRole("button", { name: "Get demo wallet" }).click();
  await expect(b.getByText(/balance 100 demo dollars/)).toBeVisible({ timeout: 15_000 });
  console.log(`fresh demo wallet ready in ${Date.now() - asked} ms`);
  // The label, and 100 demo dollars from a faucet tx the new account signed and paid for in XLM.
  await expect(b.getByText(/Demo wallet, testnet only/)).toBeVisible();
  await fund(b, 1, { name: "Bo" });

  // F5.2: each donor sees exactly their own slots as "yours": A has 1–21, B has 22.
  await expect(b.locator(".donor-grid .slot-tag")).toHaveCount(1, { timeout: 15_000 });
  await expect(b.getByRole("button", { name: /^Slot 22, yours/ })).toBeVisible();
  await shot(b, "sc6-yours-390");
  await a.reload();
  await expect(a.getByRole("button", { name: /^Slot 22, funded by Bo/ })).toBeVisible({ timeout: 30_000 });
  await expect(a.locator(".donor-grid .slot-tag")).toHaveCount(21);
  await expect(a.getByRole("button", { name: /^Slot 21, yours/ })).toBeVisible();
});
