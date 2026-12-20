import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { loadSigner, vendorSigner } from "./keys";
import { forgetOwnWallet, loadOwnWallet } from "./ownWallet";
import { isWallet } from "./signer";

// A minimal localStorage for the node test environment.
const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

const demo = Keypair.random();
const own = Keypair.random().publicKey();
const saveOwn = (role: "vendor" | "donor", address: string) =>
  localStorage.setItem(`tuppence.${role}.wallet`, JSON.stringify({ address, id: "varial", name: "Varial" }));

describe("F14 who signs", () => {
  beforeEach(() => store.clear());

  it("uses the connected wallet before the demo key, and the demo key after Disconnect", () => {
    localStorage.setItem("tuppence.donor.secret", demo.secret());
    saveOwn("donor", own);
    const s = loadSigner("donor");
    expect(isWallet(s)).toBe(true);
    expect(s?.publicKey()).toBe(own);
    forgetOwnWallet("donor");
    expect(isWallet(loadSigner("donor"))).toBe(false);
    expect(loadSigner("donor")?.publicKey()).toBe(demo.publicKey());
  });

  it("finds the wall's vendor among the wallet and the demo key, whichever matches", () => {
    localStorage.setItem("tuppence.vendor.secret", demo.secret());
    saveOwn("vendor", own);
    expect(vendorSigner(own)?.publicKey()).toBe(own); // a wall started with the wallet
    expect(vendorSigner(demo.publicKey())?.publicKey()).toBe(demo.publicKey()); // an older demo wall still works
    expect(vendorSigner(Keypair.random().publicKey())).toBeNull();
  });

  it("ignores a stored wallet that is broken or incomplete", () => {
    localStorage.setItem("tuppence.donor.wallet", "{not json");
    expect(loadOwnWallet("donor")).toBeNull();
    localStorage.setItem("tuppence.donor.wallet", JSON.stringify({ address: own }));
    expect(loadOwnWallet("donor")).toBeNull();
  });
});
