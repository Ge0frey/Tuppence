// J3 on testnet (F10): three tabs pass a 5-minute wall's expiry; anyone moves
// them to the community pot from the donor view; the vendor issues 3 community
// tabs from the console; an old expired tab is refused at the scanner. Waits out
// the real expiry period, so it runs for about 7 minutes.
import { expect, test } from "@playwright/test";
import { EXPLORER_TX, donorWallet, fund, shot, startWall, tabCodeFromPoster } from "./helpers";

test("J3: expired tabs feed the community pot, reissued only as community tabs", async ({ page }) => {
  test.setTimeout(15 * 60_000);

  // A wall with the 5-minute demo expiry; a donor funds 3 meals at 5 demo dollars.
  const wall = await startWall(page, { name: `J3 ${Date.now().toString(36)}` });
  await donorWallet(page, wall);
  await fund(page, 3, { name: "Ana", note: "Pass it on." });
  const fundedAt = Date.now();
  const tab1 = await tabCodeFromPoster(page, wall, 1);

  // The console: an empty pot, nothing expired yet, and when the first tab will.
  await page.goto(`/v/${wall}`);
  const pot = page.getByRole("region", { name: "Community pot" });
  await expect(pot).toContainText("0 demo dollars · 0 expired tabs", { timeout: 30_000 });
  await expect(pot.getByText(/The next waiting tab expires in [45] min\./)).toBeVisible();
  await expect(pot.getByRole("button", { name: "Move expired tabs to the pot" })).toBeDisabled();
  await expect(pot.getByRole("button", { name: /Issue/ })).toHaveCount(0);
  await shot(page, "j3-sc3-pot-empty");

  // After the expiry period, the donor view offers the move to anyone.
  await page.goto(`/w/${wall}`);
  await expect(page.getByText("3 tabs have passed this wall’s expiry.")).toBeVisible({ timeout: 8 * 60_000 });
  // The contract uses the ledger's clock; give it a margin past the browser's.
  await page.waitForTimeout(Math.max(0, fundedAt + 330_000 - Date.now()));
  await shot(page, "j3-sc6-expired");
  await page.getByRole("button", { name: "Move to community pot" }).click();
  await expect(page.getByText("Moved 3 tabs to community tabs.")).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".pot-move .txlink")).toHaveAttribute("href", EXPLORER_TX);
  for (const n of [1, 2, 3]) await expect(page.locator(`.donor-grid [data-slot="${n}"]`)).toHaveClass(/slot--moved/, { timeout: 30_000 });
  await page.locator('.donor-grid [data-slot="2"]').click();
  await expect(page.locator(".slot-detail")).toContainText("moved to community tabs");
  await shot(page, "j3-sc6-moved");

  // The vendor: 3 × 5 demo dollars in the pot, issued back as 3 community tabs.
  await page.goto(`/v/${wall}`);
  await expect(pot).toContainText("15 demo dollars · 0 expired tabs", { timeout: 30_000 });
  await expect(pot.getByText("up to 3, paid from the pot")).toBeVisible();
  await pot.getByRole("button", { name: "One tab more" }).click();
  await pot.getByRole("button", { name: "One tab more" }).click();
  await expect(pot.getByRole("button", { name: "One tab more" })).toBeDisabled();
  await pot.getByRole("button", { name: "Issue 3 community tabs" }).click();
  await expect(pot.getByText("Issued 3 community tabs.")).toBeVisible({ timeout: 120_000 });
  await expect(pot.locator(".txlink")).toHaveAttribute("href", EXPLORER_TX);
  await expect(pot).toContainText("0 demo dollars · 0 expired tabs", { timeout: 30_000 });
  await expect(page.locator(".console-stats")).toContainText("Tabs waiting3");
  await shot(page, "j3-sc3-issued");

  // The donor view: slots 4–6 are community tabs.
  await page.goto(`/w/${wall}`);
  for (const n of [4, 5, 6]) await expect(page.locator(`.donor-grid [data-slot="${n}"]`)).toContainText("Community tab", { timeout: 30_000 });

  // An old expired tab is refused at the scanner.
  await page.goto(`/v/${wall}/scan`);
  await page.getByLabel("Or type the code").fill(tab1);
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("Don’t serve.", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Expired: its value moved to community tabs")).toBeVisible();
  await shot(page, "j3-sc4-expired");
});
