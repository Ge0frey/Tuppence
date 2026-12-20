import { describe, expect, it } from "vitest";
import { CHECK_ALPHABET, checkChar, parseTabUrl, parseTypedCode, tabCode, tabUrl } from "./tabcode";

const WALL = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const OTHER = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

describe("check character", () => {
  it("is deterministic and drawn from the 23-character alphabet", () => {
    expect(CHECK_ALPHABET).toHaveLength(23);
    const c = checkChar(WALL, 1, 2);
    expect(checkChar(WALL, 1, 2)).toBe(c);
    expect(CHECK_ALPHABET).toContain(c);
  });

  it("spreads over the alphabet across a poster", () => {
    const seen = new Set<string>();
    for (let slot = 1; slot <= 64; slot++) seen.add(checkChar(WALL, 1, slot));
    expect(seen.size).toBeGreaterThan(15);
  });

  it("depends on the wall, so another wall's code fails the check", () => {
    const differs = Array.from({ length: 64 }, (_, i) => checkChar(WALL, 1, i + 1) !== checkChar(OTHER, 1, i + 1));
    expect(differs.filter(Boolean).length).toBeGreaterThan(50);
  });
});

describe("typed codes (F4.2: a wrong check character is refused before any network call)", () => {
  it("accepts the printed code, in any case and with spaces", () => {
    const code = tabCode({ wall: WALL, poster: 1, slot: 2 });
    expect(parseTypedCode(WALL, code)).toEqual({ ok: true, tab: { wall: WALL, poster: 1, slot: 2 } });
    expect(parseTypedCode(WALL, ` ${code.toLowerCase().replace(/-/g, " - ")} `)).toMatchObject({ ok: true });
  });

  it("refuses a wrong check character", () => {
    const right = checkChar(WALL, 1, 2);
    const wrong = CHECK_ALPHABET.split("").find((c) => c !== right)!;
    expect(parseTypedCode(WALL, `1-2-${wrong}`)).toEqual({ ok: false, reason: "check" });
  });

  it("refuses malformed codes and slots outside 1–64", () => {
    for (const bad of ["", "1-2", "1-2-KK", "abc", "0-2-K", "1-0-K", "1-65-K", "1--2-K"]) {
      expect(parseTypedCode(WALL, bad)).toMatchObject({ ok: false, reason: "format" });
    }
  });
});

describe("tab URLs", () => {
  it("round-trips through the QR payload", () => {
    const url = tabUrl("https://tuppence.example/", { wall: WALL, poster: 2, slot: 64 });
    expect(url).toMatch(new RegExp(`^https://tuppence\\.example/t/${WALL}/2/64\\?c=[${CHECK_ALPHABET}]$`));
    expect(parseTabUrl(WALL, url)).toEqual({ ok: true, tab: { wall: WALL, poster: 2, slot: 64 } });
  });

  it("refuses another wall's tab, naming the wall", () => {
    const url = tabUrl("http://localhost:5173", { wall: OTHER, poster: 1, slot: 1 });
    expect(parseTabUrl(WALL, url)).toEqual({ ok: false, reason: "other-wall", wall: OTHER });
  });

  it("refuses tampered and unrelated payloads", () => {
    const url = tabUrl("http://localhost:5173", { wall: WALL, poster: 1, slot: 3 });
    const right = checkChar(WALL, 1, 3);
    const wrong = CHECK_ALPHABET.split("").find((c) => c !== right)!;
    expect(parseTabUrl(WALL, url.replace(/c=.$/, `c=${wrong}`))).toEqual({ ok: false, reason: "check" });
    expect(parseTabUrl(WALL, "https://example.com/menu")).toMatchObject({ ok: false, reason: "format" });
    expect(parseTabUrl(WALL, "WIFI:S:cafe;;")).toMatchObject({ ok: false, reason: "format" });
  });
});
