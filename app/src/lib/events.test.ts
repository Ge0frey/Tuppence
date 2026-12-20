import { describe, expect, it } from "vitest";
import { cursorLedger, fundingTx, ledgerAt, redemptionTx } from "./events";
import showcase from "../config/showcase.json";

// The RPC's window as read on testnet: oldest and latest ledgers with close times.
const clock = { oldest: 6_219_592, oldestT: 1_766_000_000, latest: 6_340_551, latestT: 1_766_000_000 + 120_959 * 5 };

describe("event lookups aim at the right ledgers", () => {
  it("places a moment by the window's own close times", () => {
    expect(ledgerAt(clock, clock.oldestT)).toBe(clock.oldest);
    expect(ledgerAt(clock, clock.latestT)).toBe(clock.latest);
    expect(ledgerAt(clock, clock.oldestT + 50_000)).toBe(clock.oldest + 10_000);
  });

  it("clamps moments outside the window to its ends", () => {
    expect(ledgerAt(clock, 0)).toBe(clock.oldest);
    expect(ledgerAt(clock, clock.latestT + 3_600)).toBe(clock.latest);
  });

  it("reads the ledger out of a getEvents cursor", () => {
    expect(cursorLedger("0027232472068521983-4294967295")).toBe(6_340_553); // a cursor returned on testnet
    expect(cursorLedger(`${(6_333_547n << 32n).toString().padStart(19, "0")}-4294967295`)).toBe(6_333_547);
  });
});

describe("the seeded showcase keeps its links after the RPC forgets its events", () => {
  it("answers from the recorded hashes, whatever the time", async () => {
    const f = showcase.fundings[0];
    const r = showcase.redemptions[0];
    expect(await fundingTx(showcase.wall, f.id, 0)).toEqual({ hash: f.tx });
    expect(await redemptionTx(showcase.wall, 1, r.slot, 0)).toEqual({ hash: r.tx });
  });
});
