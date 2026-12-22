// Demo wallets: testnet keys made and kept in this browser's local storage.
// The first wallet comes from Friendbot; a second role's wallet is created by
// the first with a create-account operation, so a browser needs one Friendbot call.
import { Keypair } from "@stellar/stellar-sdk";
import { config } from "../config";
import { createAccountFrom, server, withTimeout } from "./chain";
import { loadOwnWallet } from "./ownWallet";
import type { Signer } from "./signer";

export type Role = "vendor" | "donor";
/** What a browser's first wallet (10,000 XLM from Friendbot) gives its second: enough for several calls when storage rent is high. */
const SECOND_WALLET_XLM = 4_000n;
const storageKey = (role: Role) => `tuppence.${role}.secret`;

export function loadKey(role: Role): Keypair | null {
  try {
    const s = localStorage.getItem(storageKey(role));
    return s ? Keypair.fromSecret(s) : null;
  } catch {
    return null;
  }
}

export async function xlmBalance(pub: string): Promise<bigint | null> {
  try {
    const entry = await withTimeout(server.getAccountEntry(pub), 10_000, "account");
    return BigInt(entry.balance);
  } catch {
    return null;
  }
}

export class FaucetBusy extends Error {
  constructor() {
    super("The testnet faucet is busy. Retry in a minute");
  }
}

async function friendbot(pub: string): Promise<void> {
  let r: Response;
  try {
    r = await withTimeout(fetch(`${config.friendbotUrl}/?addr=${encodeURIComponent(pub)}`), 20_000, "friendbot");
  } catch {
    throw new FaucetBusy();
  }
  if (r.ok) return;
  // Friendbot answers 400 when the account already exists: that's a funded account.
  if ((await xlmBalance(pub)) !== null) return;
  throw new FaucetBusy();
}

/** The signer in this browser that is this wall's vendor, own wallet or demo key, if any. */
export function vendorSigner(vendor: string): Signer | null {
  const own = loadOwnWallet("vendor");
  if (own?.publicKey() === vendor) return own;
  const kp = loadKey("vendor");
  return kp?.publicKey() === vendor ? kp : null;
}

/** The role's signer in this browser: the person's own wallet if they connected one, else the demo key. */
export function loadSigner(role: Role): Signer | null {
  return loadOwnWallet(role) ?? loadKey(role);
}

/**
 * Returns this browser's signer for the role, creating and funding a demo wallet if
 * needed. A connected wallet whose account doesn't exist on testnet yet gets Friendbot.
 */
export async function ensureWallet(role: Role): Promise<Signer> {
  const own = loadOwnWallet(role);
  if (own) {
    if ((await xlmBalance(own.publicKey())) === null) await friendbot(own.publicKey());
    return own;
  }
  let kp = loadKey(role);
  if (kp && (await xlmBalance(kp.publicKey())) !== null) return kp;
  if (!kp) {
    kp = Keypair.random();
    localStorage.setItem(storageKey(role), kp.secret());
  }
  const other = loadKey(role === "vendor" ? "donor" : "vendor");
  const otherBalance = other ? await xlmBalance(other.publicKey()) : null;
  if (other && otherBalance !== null && otherBalance > (SECOND_WALLET_XLM + 1_000n) * 10_000_000n) {
    await createAccountFrom(other, kp.publicKey(), SECOND_WALLET_XLM.toString());
  } else {
    await friendbot(kp.publicKey());
  }
  return kp;
}

// F11 paired scanners: one key per wall, made by the vendor's console and carried
// to the phone in a pairing link's fragment (never sent to a server).
const scannerKey = (wall: string) => `tuppence.scanner.${wall}`;

export function loadScanner(wall: string): Keypair | null {
  try {
    const s = localStorage.getItem(scannerKey(wall));
    return s ? Keypair.fromSecret(s) : null;
  } catch {
    return null;
  }
}

export function saveScanner(wall: string, kp: Keypair): void {
  localStorage.setItem(scannerKey(wall), kp.secret());
}

/** The pairing link a phone opens: `/pair#w=<wall>&k=<scanner secret>`. */
export function pairingUrl(base: string, wall: string, kp: Keypair): string {
  return `${base.replace(/\/+$/, "")}/pair#${new URLSearchParams({ w: wall, k: kp.secret() })}`;
}

/** Reads a pairing fragment; null when it isn't a wall and a valid secret key. */
export function readPairing(hash: string): { wall: string; kp: Keypair } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const wall = p.get("w") ?? "";
  const secret = p.get("k") ?? "";
  if (!/^C[A-Z2-7]{55}$/.test(wall)) return null;
  try {
    return { wall, kp: Keypair.fromSecret(secret) };
  } catch {
    return null;
  }
}
