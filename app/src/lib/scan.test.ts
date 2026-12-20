import { describe, expect, it } from "vitest";
import { CHECK_ALPHABET, checkChar, tabUrl } from "./tabcode";
import { CHECK_LINE, NOT_A_TAB, readQr, readTyped } from "./scan";

const WALL = "CDDK5GG36Z4UIXJ3KW2KEDAR5PL6E46GYHCAALRDB4TD3TKIUCJLW6TG";
const OTHER = "CD42DS2JTDR4N4LMOUTCFKO6PY7FE52GSYZ3OYAR4ONRFFSQREXNW3S7";
const BASE = "https://tuppence.example";

describe("scan decisions, made before any network call (F4.2, other-wall tabs)", () => {
  it("a typed code with the right check letter names the slot", () => {
    const c = checkChar(WALL, 1, 2);
    expect(readTyped(WALL, `1-2-${c}`)).toEqual({ kind: "tab", tab: { wall: WALL, poster: 1, slot: 2 } });
  });

  it("a typed code with a wrong check letter is refused with the check message", () => {
    const wrong = CHECK_ALPHABET.split("").find((c) => c !== checkChar(WALL, 1, 2))!;
    expect(readTyped(WALL, `1-2-${wrong}`)).toEqual({ kind: "fix", message: CHECK_LINE });
  });

  it("a QR of this wall's tab names the slot", () => {
    expect(readQr(WALL, tabUrl(BASE, { wall: WALL, poster: 2, slot: 64 }))).toEqual({ kind: "tab", tab: { wall: WALL, poster: 2, slot: 64 } });
  });

  it("another wall's tab is refused, naming that wall when this browser knows it", () => {
    const raw = tabUrl(BASE, { wall: OTHER, poster: 1, slot: 1 });
    expect(readQr(WALL, raw)).toEqual({ kind: "refuse", word: "Don’t serve.", line: "This tab is for another wall, CD42…W3S7. Don’t serve from this tab." });
    expect(readQr(WALL, raw, { [OTHER]: "Rua Canteen" })).toMatchObject({ kind: "refuse", line: "This tab is for another wall, Rua Canteen (CD42…W3S7). Don’t serve from this tab." });
  });

  it("a QR whose check letter was altered, or that isn't a tab, stays on the camera with a message", () => {
    const good = tabUrl(BASE, { wall: WALL, poster: 1, slot: 2 });
    const wrong = CHECK_ALPHABET.split("").find((c) => c !== checkChar(WALL, 1, 2))!;
    expect(readQr(WALL, good.replace(/c=.$/, `c=${wrong}`))).toEqual({ kind: "fix", message: CHECK_LINE });
    expect(readQr(WALL, "https://example.com/menu")).toEqual({ kind: "fix", message: NOT_A_TAB });
    expect(readQr(WALL, "WIFI:S:cafe;T:WPA;P:secret;;")).toEqual({ kind: "fix", message: NOT_A_TAB });
  });
});
