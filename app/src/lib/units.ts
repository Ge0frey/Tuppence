// Token amounts: 7 decimals on chain, plain numbers on screen ("5", "12.5", "1,000").
import { config } from "../config";
export const DECIMALS = 7;
const SCALE = 10n ** BigInt(DECIMALS);

/** "5" or "5.25" → 52_500_000n; null when it isn't a positive-or-zero amount with at most 7 decimals. */
export function toUnits(input: string | number): bigint | null {
  const s = String(input).trim().replace(/,/g, "");
  const m = s.match(/^(\d{1,12})(?:\.(\d{1,7}))?$/);
  if (!m) return null;
  return BigInt(m[1]) * SCALE + BigInt((m[2] ?? "").padEnd(DECIMALS, "0"));
}

export function fromUnits(units: bigint): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = (abs / SCALE).toLocaleString("en-US");
  const frac = (abs % SCALE).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return `${neg ? "−" : ""}${whole}${frac ? "." + frac : ""}`;
}

/** XLM balances arrive in stroops (also 7 decimals); shown without fractions. */
export const xlm = (stroops: bigint) => (stroops / SCALE).toLocaleString("en-US");

/** What a wall's token is called on screen: "demo dollars", or "testnet USDC" on the USDC wall. */
export const unitOf = (token?: string) => (token && token === config.usdcTokenId ? "testnet USDC" : "demo dollars");
