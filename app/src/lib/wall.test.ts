import { describe, expect, it } from "vitest";
import type { PosterView } from "../contracts/wall";
import { fundColor, readPoster, slotLabel, todayCount, whoLine } from "./wall";

const ANA = "GANA";
function view(filled: number, redeemed = 0n, moved = 0n): PosterView {
  return {
    poster: {
      id: 1,
      price: 50_000_000n,
      filled,
      redeemed,
      moved,
      slots: Array.from({ length: filled }, (_, i) => ({ funding: i < 3 ? 1 : 2, funded_at: 1_797_675_675n, redeemed_day: (redeemed >> BigInt(i)) & 1n ? 20_806 : 0 })),
    },
    fundings: [
      { id: 1, donor: ANA, poster: 1, first_slot: 0, count: 3, name: "Ana", note: "Enjoy, from Lisbon", at: 1n, community: false },
      { id: 2, donor: "GBEN", poster: 1, first_slot: 3, count: 2, name: "", note: "", at: 2n, community: false },
    ],
  };
}

describe("readPoster", () => {
  it("maps bitmaps to slot states and counts (J1 end state: slot 2 redeemed)", () => {
    const p = readPoster(view(3, 0b010n), ANA);
    expect(p.slots.map((s) => s.status).slice(0, 4)).toEqual(["funded", "redeemed", "funded", "open"]);
    expect(p.counts).toEqual({ funded: 3, redeemed: 1, moved: 0, waiting: 2 });
    expect(p.slots[1].day).toBe(20_806);
    expect(p.slots).toHaveLength(64);
  });

  it("marks exactly the donor's own slots as yours (F5.2)", () => {
    const p = readPoster(view(5), ANA);
    expect(p.slots.filter((s) => s.yours).map((s) => s.n)).toEqual([1, 2, 3]);
    expect(readPoster(view(5), "GBEN").slots.filter((s) => s.yours).map((s) => s.n)).toEqual([4, 5]);
    expect(readPoster(view(5), null).slots.some((s) => s.yours)).toBe(false);
  });

  it("shows moved slots and colors fundings in order of arrival", () => {
    const p = readPoster(view(5, 0n, 0b10000n));
    expect(p.slots[4].status).toBe("moved");
    expect(p.counts.moved).toBe(1);
    expect([1, 2, 5, 6].map(fundColor)).toEqual([0, 1, 4, 0]);
  });
});

describe("labels", () => {
  it("names each slot state for screen readers", () => {
    const p = readPoster(view(3, 0b010n), ANA);
    expect(slotLabel(p.slots[0], 20_806)).toBe("Slot 1, yours, funded by Ana, waiting");
    expect(slotLabel(p.slots[1], 20_806)).toBe("Slot 2, redeemed today");
    expect(slotLabel(p.slots[1], 20_807)).toBe("Slot 2, redeemed on 19 Dec");
    expect(slotLabel(p.slots[10])).toBe("Slot 11, open for a donor");
    expect(whoLine(view(1).fundings[0])).toBe("Ana: Enjoy, from Lisbon");
  });

  it("resets today's count on a new UTC day", () => {
    const cfg = { day: 20_806, redeemed_today: 4 } as Parameters<typeof todayCount>[0];
    expect(todayCount(cfg, 20_806)).toBe(4);
    expect(todayCount(cfg, 20_807)).toBe(0);
  });
});
