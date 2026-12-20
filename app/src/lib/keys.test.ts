import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { pairingUrl, readPairing } from "./keys";

const WALL = "CDDK5GG36Z4UIXJ3KW2KEDAR5PL6E46GYHCAALRDB4TD3TKIUCJLW6TG";

describe("F11 pairing links", () => {
  it("carry the wall and the scanner key in the fragment only", () => {
    const kp = Keypair.random();
    const url = new URL(pairingUrl("https://tuppence.example/", WALL, kp));
    expect(url.pathname).toBe("/pair");
    expect(url.search).toBe("");
    const back = readPairing(url.hash);
    expect(back?.wall).toBe(WALL);
    expect(back?.kp.publicKey()).toBe(kp.publicKey());
  });

  it("refuse a link with a bad wall or key", () => {
    const kp = Keypair.random();
    expect(readPairing(`w=GABC&k=${kp.secret()}`)).toBeNull();
    expect(readPairing(`w=${WALL}&k=SNOTAKEY`)).toBeNull();
    expect(readPairing(`w=${WALL}`)).toBeNull();
    expect(readPairing("")).toBeNull();
  });
});
