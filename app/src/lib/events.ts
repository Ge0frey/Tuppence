// Transaction hashes for a wall's fundings and redemptions, found in its
// contract events. The RPC keeps events for about 7 days, and one getEvents
// call scans a limited range of ledgers, so each lookup aims at the ledgers
// around the moment it happened (a funding's timestamp, a redemption's UTC
// day), placed by the RPC's own oldest and latest ledger close times.
import { useEffect, useState } from "react";
import { xdr } from "@stellar/stellar-sdk";
import { server } from "./chain";
import showcase from "../config/showcase.json";
import usdcWall from "../config/usdc-wall.json";

export type TxRef = { hash: string } | { expired: true } | { missing: true };

interface Clock {
  oldest: number;
  oldestT: number;
  latest: number;
  latestT: number;
}

let clock: { p: Promise<Clock>; at: number } | null = null;

/** The RPC's event window: its oldest and latest ledgers with their close times (re-read every minute). */
function rpcClock(): Promise<Clock> {
  if (!clock || Date.now() - clock.at > 60_000) {
    const p = readClock();
    clock = { p, at: Date.now() };
    p.catch(() => {
      clock = null;
    });
  }
  return clock.p;
}

async function readClock(): Promise<Clock> {
  const { sequence } = await server.getLatestLedger();
  const r = await server.getEvents({ startLedger: sequence, filters: [], limit: 1 });
  return { oldest: r.oldestLedger, oldestT: Number(r.oldestLedgerCloseTime), latest: r.latestLedger, latestT: Number(r.latestLedgerCloseTime) };
}

/** The ledger that closed nearest to a unix time, by linear interpolation. */
export function ledgerAt(c: Clock, t: number): number {
  if (t <= c.oldestT) return c.oldest;
  if (t >= c.latestT) return c.latest;
  return Math.round(c.oldest + ((t - c.oldestT) * (c.latest - c.oldest)) / (c.latestT - c.oldestT));
}

/** The ledger a getEvents cursor points at (its TOID's upper 32 bits). */
export const cursorLedger = (cursor: string) => Number(BigInt(cursor.split("-")[0]) >> 32n);

const MARGIN = 120; // ledgers (about 10 minutes) either side of the estimate
const MAX_PAGES = 4;

async function findTx(wall: string, topics: xdr.ScVal[], from: number, to: number): Promise<TxRef> {
  const c = await rpcClock();
  if (to < c.oldestT) return { expired: true };
  const end = ledgerAt(c, to) + MARGIN;
  const filters = [{ type: "contract" as const, contractIds: [wall], topics: [topics.map((t) => t.toXDR("base64"))] }];
  let r = await server.getEvents({ startLedger: Math.max(c.oldest, ledgerAt(c, from) - MARGIN), filters, limit: 1 });
  for (let page = 1; ; page++) {
    if (r.events[0]) return { hash: r.events[0].txHash };
    if (page >= MAX_PAGES || !r.cursor || cursorLedger(r.cursor) >= Math.min(end, r.latestLedger)) return { missing: true };
    r = await server.getEvents({ cursor: r.cursor, filters, limit: 1 });
  }
}

const cache = new Map<string, Promise<TxRef>>();

function cached(key: string, load: () => Promise<TxRef>): Promise<TxRef> {
  const hit = cache.get(key);
  if (hit) return hit;
  const p = load().then((ref) => {
    if ("missing" in ref) cache.delete(key); // not indexed yet, perhaps: ask again next time
    return ref;
  });
  p.catch(() => cache.delete(key));
  cache.set(key, p);
  return p;
}

// The seeded walls' hashes, as recorded by the scripts that made them, so their
// links outlive the RPC's 7-day event window. Every seeded slot is on poster 1.
for (const seed of [showcase, usdcWall]) {
  for (const f of seed.fundings) cache.set(`${seed.wall}/f/${f.id}`, Promise.resolve({ hash: f.tx }));
  for (const r of seed.redemptions) cache.set(`${seed.wall}/r/1/${r.slot}`, Promise.resolve({ hash: r.tx }));
}

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const u32 = (n: number) => xdr.ScVal.scvU32(n);

/** The tx that made funding `id`, which happened at unix time `at`. */
export const fundingTx = (wall: string, id: number, at: number) =>
  cached(`${wall}/f/${id}`, () => findTx(wall, [sym("funded"), u32(id)], at - 60, at + 60));

/** The tx that redeemed a slot (1-based) on UTC day `day`. */
export const redemptionTx = (wall: string, poster: number, slot: number, day: number) =>
  cached(`${wall}/r/${poster}/${slot}`, () => findTx(wall, [sym("redeemed"), u32(poster), u32(slot - 1)], day * 86_400, day * 86_400 + 86_400));

/** Remembers a hash this browser already holds (it sent the tx), sparing a lookup. */
export function rememberRedemption(wall: string, poster: number, slot: number, hash: string) {
  cache.set(`${wall}/r/${poster}/${slot}`, Promise.resolve({ hash }));
}

/** A lookup as React state: null while loading or when there's nothing to look up. */
export function useTxRef(load: (() => Promise<TxRef>) | null, key: string): TxRef | null {
  const [ref, setRef] = useState<{ key: string; ref: TxRef } | null>(null);
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then(
      (r) => live && setRef({ key, ref: r }),
      () => live && setRef({ key, ref: { missing: true } }),
    );
    return () => {
      live = false;
    };
    // `key` names the lookup; `load` is rebuilt every render, so it isn't a dependency.
  }, [key]);
  return ref && ref.key === key ? ref.ref : null;
}
