// Contract errors, by code, as people read them. Codes come from the contracts'
// error enums (wall: WallError, factory: FactoryError, demo token: TokenError).
import { WalletRefused } from "./signer";

export type Source = "wall" | "factory" | "token";

export class ContractError extends Error {
  readonly code: number;
  readonly source: Source;
  constructor(source: Source, code: number) {
    super(`${source} error ${code}`);
    this.source = source;
    this.code = code;
  }
}

/** The wallet can't cover a call's fee while testnet's storage rent is high. Amounts in stroops. */
export class HighFees extends Error {
  constructor(needed: bigint, has: bigint) {
    const xlm = (v: bigint) => (v / 10_000_000n).toLocaleString("en-US");
    super(`Testnet’s storage fees are unusually high right now: this needs about ${xlm(needed)} test XLM, and this wallet has ${xlm(has)}. The showcase wall still shows a finished history.`);
  }
}

export const WALL = {
  NotAuthorized: 1,
  BadPoster: 2,
  NotFunded: 3,
  AlreadyRedeemed: 4,
  Expired: 5,
  DailyCapReached: 6,
  BadAmount: 7,
  TextTooLong: 8,
  NothingToRoll: 9,
  PotTooSmall: 10,
  BadConfig: 11,
  TooFewFunds: 12,
} as const;

const WALL_TEXT: Record<number, string> = {
  1: "This key can’t redeem on this wall. Only the vendor or a paired scanner can.",
  2: "That poster doesn’t exist on this wall.",
  3: "This slot isn’t funded. Don’t serve from this tab.",
  4: "Already redeemed today. Don’t serve from this tab.",
  5: "Expired: its value moved to community tabs",
  6: "Daily cap reached, resets 00:00 UTC",
  7: "Meals must be 1–10 at a time.",
  8: "The name is over 24 characters or the note over 80.",
  9: "No tab on this poster has expired yet.",
  10: "The pot doesn’t cover that many meals.",
  11: "Check the wall settings: price above 0, cap 1–200, a name up to 32 characters.",
  12: "Not enough demo dollars for these meals.",
};
const FACTORY_TEXT: Record<number, string> = {
  1: "Check the wall settings: price above 0, cap 1–200, a name up to 32 characters.",
};
const TOKEN_TEXT: Record<number, string> = {
  1: "This wallet already holds 1,000 demo dollars, the faucet’s limit.",
  2: "Not enough demo dollars.",
};

/** Finds "Error(Contract, #N)" in a simulation or transaction error. */
export function contractCode(e: unknown): number | null {
  const text = e instanceof Error ? `${e.message} ${(e as { cause?: unknown }).cause ?? ""}` : String(e);
  const m = text.match(/Error\(Contract, #(\d+)\)/);
  return m ? Number(m[1]) : null;
}

export function messageFor(e: unknown, source: Source = "wall"): string {
  if (e instanceof WalletRefused || e instanceof HighFees) return e.message;
  if (e instanceof ContractError) {
    const table = e.source === "wall" ? WALL_TEXT : e.source === "factory" ? FACTORY_TEXT : TOKEN_TEXT;
    return table[e.code] ?? `The contract refused it (error ${e.code}).`;
  }
  const code = contractCode(e);
  if (code !== null) return messageFor(new ContractError(source, code));
  if (e instanceof TypeError || /fetch|network|Failed to fetch|timeout|ECONN/i.test(String((e as Error)?.message ?? e))) {
    return "Can’t reach Stellar testnet.";
  }
  return (e as Error)?.message || "Something went wrong.";
}
