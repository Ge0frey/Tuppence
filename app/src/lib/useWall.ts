// Reads a wall from testnet every 4 s: its config and one poster with its fundings.
import { useCallback } from "react";
import type { PosterView, WallConfig } from "../contracts/wall";
import { read, tokenAt, wallAt } from "./chain";
import { ContractError } from "./errors";
import { usePolling } from "./poll";

export interface WallRead {
  cfg: WallConfig;
  /** Every poster, 1..poster_count, with their fundings. */
  posters: PosterView[];
  /** The wall's token balance, when asked for. */
  balance?: bigint;
}

export class WallMissing extends Error {
  constructor() {
    super("This wall doesn’t exist on testnet.");
  }
}

export async function readWall(id: string, withBalance = false): Promise<WallRead> {
  let cfg: WallConfig;
  try {
    cfg = await read(wallAt(id).config(), "wall");
  } catch (e) {
    // A contract that isn't on the ledger fails simulation with Error(Storage, MissingValue).
    if (!(e instanceof ContractError) && /Error\(Storage, MissingValue\)/.test(String((e as Error).message))) {
      throw new WallMissing();
    }
    throw e;
  }
  const posters = await Promise.all(
    Array.from({ length: cfg.poster_count }, (_, i) => read(wallAt(id).poster_view({ poster: i + 1 }), "wall")),
  );
  const balance = withBalance ? await read(tokenAt(cfg.token).balance({ id }), "token") : undefined;
  return { cfg, posters, balance };
}

export function useWall(id: string, opts: { balance?: boolean; ms?: number } = {}) {
  const load = useCallback(() => readWall(id, !!opts.balance), [id, opts.balance]);
  return usePolling(load, opts.ms ?? 4_000, [id, opts.balance]);
}
