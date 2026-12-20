// Tab codes: how a paper tab names its slot.
//
// Every funded slot prints as a tab with a QR of its tab URL,
// `<base>/t/<wall>/<poster>/<slot>?c=<check>`, and the same slot as a typed
// code, `poster-slot-check` (for example `1-2-K`), for crumpled QR codes.
// Slots are numbered 1–64 on paper.
//
// The check character is a typo guard for typed codes, not a secret: tabs hold
// no secret, and only the vendor's or a paired scanner's signature redeems.
import { hash, StrKey } from "@stellar/stellar-sdk";

/** 23 characters with no look-alikes (no B/8, G/6, I/1, L, O/0, S/5, Z/2). */
export const CHECK_ALPHABET = "ACDEFHJKMNPQRTUVWXY3479";
export const SLOTS_PER_POSTER = 64;

export interface TabRef {
  wall: string;
  poster: number;
  /** 1–64, as printed. */
  slot: number;
}

export function checkChar(wall: string, poster: number, slot: number): string {
  const digest = hash(`${wall}:${poster}:${slot}`);
  return CHECK_ALPHABET[digest[0] % CHECK_ALPHABET.length];
}

export function tabCode(t: TabRef): string {
  return `${t.poster}-${t.slot}-${checkChar(t.wall, t.poster, t.slot)}`;
}

export function tabUrl(base: string, t: TabRef): string {
  const root = base.replace(/\/+$/, "");
  return `${root}/t/${t.wall}/${t.poster}/${t.slot}?c=${checkChar(t.wall, t.poster, t.slot)}`;
}

export type TabParse =
  | { ok: true; tab: TabRef }
  | { ok: false; reason: "format" | "check" }
  | { ok: false; reason: "other-wall"; wall: string };

function inRange(poster: number, slot: number): boolean {
  return Number.isInteger(poster) && poster >= 1 && Number.isInteger(slot) && slot >= 1 && slot <= SLOTS_PER_POSTER;
}

/**
 * A typed code for the wall the scanner is working. The check character is
 * validated here, before any network call.
 */
export function parseTypedCode(wall: string, input: string): TabParse {
  const m = input
    .trim()
    .toUpperCase()
    .match(/^(\d{1,4})\s*[-–\s]\s*(\d{1,2})\s*[-–\s]\s*([A-Z0-9])$/);
  if (!m) return { ok: false, reason: "format" };
  const poster = Number(m[1]);
  const slot = Number(m[2]);
  if (!inRange(poster, slot)) return { ok: false, reason: "format" };
  if (m[3] !== checkChar(wall, poster, slot)) return { ok: false, reason: "check" };
  return { ok: true, tab: { wall, poster, slot } };
}

/**
 * A scanned tab URL. Another wall's tab is refused here, with no network call.
 */
export function parseTabUrl(wall: string, scanned: string): TabParse {
  let path: string;
  let check: string | null;
  try {
    const u = new URL(scanned.trim(), "https://tab.invalid");
    path = u.pathname;
    check = u.searchParams.get("c");
  } catch {
    return { ok: false, reason: "format" };
  }
  const m = path.match(/\/t\/([A-Z0-9]{56})\/(\d{1,4})\/(\d{1,2})\/?$/);
  if (!m || !StrKey.isValidContract(m[1])) return { ok: false, reason: "format" };
  const tab = { wall: m[1], poster: Number(m[2]), slot: Number(m[3]) };
  if (!inRange(tab.poster, tab.slot)) return { ok: false, reason: "format" };
  if (tab.wall !== wall) return { ok: false, reason: "other-wall", wall: tab.wall };
  if ((check ?? "").toUpperCase() !== checkChar(tab.wall, tab.poster, tab.slot)) {
    return { ok: false, reason: "check" };
  }
  return { ok: true, tab };
}
