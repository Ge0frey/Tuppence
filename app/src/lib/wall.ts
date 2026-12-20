// The wall as the screens see it: one poster's 64 slots, each open, funded,
// redeemed or moved to the community pot, with its funding's name, note and color.
import type { Funding, PosterView, WallConfig } from "../contracts/wall";

export const SLOTS = 64;
export type SlotStatus = "open" | "funded" | "redeemed" | "moved";

export interface SlotView {
  /** 1–64, as printed. */
  n: number;
  status: SlotStatus;
  funding?: Funding;
  /** Funding color 0–4, by order of arrival. */
  fund?: number;
  /** UTC day number of the redemption. */
  day?: number;
  fundedAt?: number;
  yours: boolean;
}

export interface PosterState {
  id: number;
  price: bigint;
  filled: number;
  slots: SlotView[];
  counts: { funded: number; redeemed: number; moved: number; waiting: number };
}

export const utcDay = (ms = Date.now()) => Math.floor(ms / 86_400_000);
export const fundColor = (fundingId: number) => (fundingId - 1) % 5;
const bit = (mask: bigint, i: number) => ((mask >> BigInt(i)) & 1n) === 1n;

export function readPoster(view: PosterView, me?: string | null): PosterState {
  const { poster, fundings } = view;
  const byId = new Map(fundings.map((f) => [f.id, f]));
  const slots: SlotView[] = [];
  const counts = { funded: 0, redeemed: 0, moved: 0, waiting: 0 };
  for (let i = 0; i < SLOTS; i++) {
    if (i >= poster.filled) {
      slots.push({ n: i + 1, status: "open", yours: false });
      continue;
    }
    const s = poster.slots[i];
    const funding = byId.get(s.funding);
    const redeemed = bit(poster.redeemed, i);
    const moved = bit(poster.moved, i);
    const status: SlotStatus = redeemed ? "redeemed" : moved ? "moved" : "funded";
    counts.funded++;
    if (redeemed) counts.redeemed++;
    else if (moved) counts.moved++;
    else counts.waiting++;
    slots.push({
      n: i + 1,
      status,
      funding,
      fund: fundColor(s.funding),
      day: redeemed ? s.redeemed_day : undefined,
      fundedAt: Number(s.funded_at),
      yours: !!me && !!funding && funding.donor === me,
    });
  }
  return { id: poster.id, price: poster.price, filled: poster.filled, slots, counts };
}

/** Redemptions counted against today's cap (the contract resets the count on a new UTC day). */
export const todayCount = (cfg: WallConfig, today = utcDay()) => (cfg.day === today ? cfg.redeemed_today : 0);

export function dayLabel(day: number, today = utcDay()): string {
  if (day === today) return "today";
  return new Date(day * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function slotLabel(s: SlotView, today = utcDay()): string {
  const who = s.funding?.name ? ` by ${s.funding.name}` : "";
  switch (s.status) {
    case "funded":
      return `Slot ${s.n}, ${s.yours ? "yours, " : ""}funded${who}, waiting`;
    case "redeemed":
      return `Slot ${s.n}, redeemed ${s.day === today ? "today" : `on ${dayLabel(s.day ?? 0, today)}`}`;
    case "moved":
      return `Slot ${s.n}, moved to community tabs`;
    default:
      return `Slot ${s.n}, open for a donor`;
  }
}

/** "Ana: Enjoy, from Lisbon", or whichever of the two exists. */
export function whoLine(f?: Funding): string {
  if (!f) return "";
  if (f.community) return f.note || "Community tab";
  return f.name && f.note ? `${f.name}: ${f.note}` : f.name || f.note || "";
}

export function shorten(t: string, n: number): string {
  return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t;
}
