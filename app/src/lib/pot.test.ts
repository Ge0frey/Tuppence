import { describe, expect, it } from "vitest";
import type { PosterView } from "../contracts/wall";
import { communityMax, expiredByPoster, expiredCount, nextExpiry } from "./pot";

/** A poster with `filled` slots funded at the given times; bits set as given. */
function poster(id: number, fundedAt: number[], redeemed = 0n, moved = 0n): PosterView {
  return {
    poster: { id, filled: fundedAt.length, price: 50_000_000n, redeemed, moved, slots: fundedAt.map((t) => ({ funding: 1, funded_at: BigInt(t), redeemed_day: 0 })) },
    fundings: [],
  } as unknown as PosterView;
}

describe("F10 expired tabs", () => {
  const FIVE_MIN = 300n;

  it("counts slots past the expiry period: 3 funded 6 minutes ago on a 5-minute wall", () => {
    const now = 10_000;
    const p = poster(1, [now - 360, now - 360, now - 360, now - 60]);
    expect(expiredByPoster([p], FIVE_MIN, now)).toEqual([{ poster: 1, count: 3 }]);
  });

  it("skips redeemed and already-moved slots, and expires exactly at funded_at + expiry", () => {
    const now = 10_000;
    const p = poster(1, [now - 300, now - 299, now - 900, now - 900], 0b0100n, 0b1000n);
    expect(expiredCount([p], FIVE_MIN, now)).toBe(1); // slot 1 at exactly 300 s; slot 2 one second short
  });

  it("reports each poster that has any", () => {
    const now = 10_000;
    expect(expiredByPoster([poster(1, [now - 400]), poster(2, [now - 10]), poster(3, [now - 400, now - 400])], FIVE_MIN, now)).toEqual([
      { poster: 1, count: 1 },
      { poster: 3, count: 2 },
    ]);
  });

  it("says how long until the next waiting slot expires", () => {
    const now = 10_000;
    expect(nextExpiry([poster(1, [now - 400, now - 100, now - 250])], FIVE_MIN, now)).toBe(50);
    expect(nextExpiry([poster(1, [now - 100], 0b1n)], FIVE_MIN, now)).toBeNull();
  });

  it("the pot pays for whole meals only, at most a poster's 64", () => {
    expect(communityMax(150_000_000n, 50_000_000n)).toBe(3);
    expect(communityMax(149_999_999n, 50_000_000n)).toBe(2);
    expect(communityMax(10_000_000_000n, 50_000_000n)).toBe(64);
    expect(communityMax(0n, 50_000_000n)).toBe(0);
  });
});
