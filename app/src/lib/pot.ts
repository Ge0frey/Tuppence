// F10 community pot: which tabs have passed the wall's expiry period, and how many
// community tabs the pot can pay for. The contract decides by the ledger's clock;
// these counts use the browser's, so a move can still find nothing to roll.
import type { Signer } from "./signer";
import type { PosterView } from "../contracts/wall";
import { sendTx, wallAt, type TxWatch } from "./chain";
import { ContractError, WALL } from "./errors";

const bit = (mask: bigint, i: number) => ((mask >> BigInt(i)) & 1n) === 1n;

/** Funded, unspent, unmoved slots whose expiry period has passed at `now` (seconds), per poster. */
export function expiredByPoster(posters: PosterView[], expirySecs: bigint, now: number): { poster: number; count: number }[] {
  const out: { poster: number; count: number }[] = [];
  for (const { poster } of posters) {
    let count = 0;
    for (let i = 0; i < poster.filled; i++) {
      if (bit(poster.redeemed, i) || bit(poster.moved, i)) continue;
      if (BigInt(now) >= BigInt(poster.slots[i].funded_at) + expirySecs) count++;
    }
    if (count > 0) out.push({ poster: poster.id, count });
  }
  return out;
}

export const expiredCount = (posters: PosterView[], expirySecs: bigint, now: number) =>
  expiredByPoster(posters, expirySecs, now).reduce((n, p) => n + p.count, 0);

/** The most community tabs one issue can pay for: whole meals in the pot, up to a poster's 64. */
export const communityMax = (pot: bigint, price: bigint) => (price > 0n ? Math.min(64, Number(pot / price)) : 0);

/** The seconds until the next waiting slot expires, or null when none is waiting. */
export function nextExpiry(posters: PosterView[], expirySecs: bigint, now: number): number | null {
  let next: number | null = null;
  for (const { poster } of posters) {
    for (let i = 0; i < poster.filled; i++) {
      if (bit(poster.redeemed, i) || bit(poster.moved, i)) continue;
      const left = Number(BigInt(poster.slots[i].funded_at) + expirySecs) - now;
      if (left > 0 && (next === null || left < next)) next = left;
    }
  }
  return next;
}

/**
 * Moves every expired slot to the pot, one roll_expired per poster that has any.
 * Anyone may sign. A poster the ledger's clock finds nothing on is skipped.
 */
export async function moveExpired(wall: string, kp: Signer, posters: PosterView[], expirySecs: bigint, watch: TxWatch = {}) {
  let moved = 0;
  const hashes: string[] = [];
  for (const { poster } of expiredByPoster(posters, expirySecs, Math.floor(Date.now() / 1000))) {
    try {
      const { result, hash } = await sendTx(wallAt(wall, kp).roll_expired({ poster }), "wall", watch);
      moved += result;
      hashes.push(hash);
    } catch (e) {
      if (e instanceof ContractError && e.code === WALL.NothingToRoll) continue;
      throw e;
    }
  }
  if (moved === 0) throw new ContractError("wall", WALL.NothingToRoll);
  return { moved, hashes };
}
