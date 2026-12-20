import { describe, expect, it } from "vitest";
import { fromUnits, toUnits } from "./units";

describe("token units", () => {
  it("parses whole and decimal amounts", () => {
    expect(toUnits("5")).toBe(50_000_000n);
    expect(toUnits("5.25")).toBe(52_500_000n);
    expect(toUnits("0.0000001")).toBe(1n);
    expect(toUnits("1,000")).toBe(10_000_000_000n);
  });
  it("refuses what isn't an amount", () => {
    for (const bad of ["", "-1", "5.12345678", "abc", "1e3", "5."]) expect(toUnits(bad)).toBeNull();
  });
  it("formats without trailing zeros", () => {
    expect(fromUnits(50_000_000n)).toBe("5");
    expect(fromUnits(52_500_000n)).toBe("5.25");
    expect(fromUnits(10_000_000_000n)).toBe("1,000");
    expect(fromUnits(0n)).toBe("0");
  });
});
