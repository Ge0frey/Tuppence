
    /**
 * Struct: Slot
 */
export interface Slot {
  funded_at: bigint;
  funding: number;
  /**
   * Day number of the redemption; meaningful only when the slot's bit is set.
   */
  redeemed_day: number;
}

/**
 * Struct: Poster
 */
export interface Poster {
  filled: number;
  id: number;
  moved: bigint;
  price: bigint;
  redeemed: bigint;
  slots: Array<Slot>;
}

/**
 * Event: Funded
 */
export interface FundedEvent {
  name: "Funded";
  data: {
    funding: number;
    donor?: string;
    poster?: number;
    first_slot?: number;
    count?: number;
    community?: boolean;
  };
}

/**
 * Event: Rolled
 */
export interface RolledEvent {
  name: "Rolled";
  data: {
    poster: number;
    count?: number;
    amount?: bigint;
  };
}

/**
 * Struct: Funding
 */
export interface Funding {
  at: bigint;
  /**
   * True for tabs reissued from the community pot.
   */
  community: boolean;
  count: number;
  donor: string;
  first_slot: number;
  id: number;
  name: string;
  note: string;
  poster: number;
}

/**
 * Event: Redeemed
 */
export interface RedeemedEvent {
  name: "Redeemed";
  data: {
    poster: number;
    slot: number;
    funding?: number;
    day?: number;
    by?: string;
  };
}

/**
 * Error Enum: WallError
 */
export const WallError = {
  /**
   * The signer is neither the vendor nor a paired scanner.
   */
  1 : { message: "NotAuthorized" },
  /**
   * The poster doesn't exist on this wall.
   */
  2 : { message: "BadPoster" },
  /**
   * The slot has not been funded yet.
   */
  3 : { message: "NotFunded" },
  /**
   * The slot was already redeemed.
   */
  4 : { message: "AlreadyRedeemed" },
  /**
   * The slot expired and its value moved to the community pot.
   */
  5 : { message: "Expired" },
  /**
   * Today's redemptions reached the daily cap.
   */
  6 : { message: "DailyCapReached" },
  /**
   * Meals must be 1–10 per funding (1–64 per community issue).
   */
  7 : { message: "BadAmount" },
  /**
   * Name over 24 bytes or note over 80 bytes.
   */
  8 : { message: "TextTooLong" },
  /**
   * No slot on the poster has expired.
   */
  9 : { message: "NothingToRoll" },
  /**
   * The pot doesn't cover that many meals.
   */
  10 : { message: "PotTooSmall" },
  /**
   * Price must be above 0, cap 1–200, name 1–32 bytes, expiry above 0.
   */
  11 : { message: "BadConfig" },
  /**
   * The donor's balance doesn't cover the meals.
   */
  12 : { message: "TooFewFunds" }
}

/**
 * A poster with the funding records its slots point at, in one read.
 */
export interface PosterView {
  fundings: Array<Funding>;
  poster: Poster;
}

/**
 * Struct: WallConfig
 */
export interface WallConfig {
  daily_cap: number;
  /**
   * Day number (UTC days since 1970) that `redeemed_today` counts.
   */
  day: number;
  expiry_secs: bigint;
  funding_count: number;
  meal_price: bigint;
  name: string;
  /**
   * Posters 1..=poster_count exist; the last one takes new fundings.
   */
  poster_count: number;
  pot: bigint;
  redeemed_today: number;
  scanners: Array<string>;
  token: string;
  vendor: string;
}

/**
 * Event: ScannerChanged
 */
export interface ScannerChangedEvent {
  name: "ScannerChanged";
  data: {
    scanner: string;
    added?: boolean;
  };
}

/**
 * Event: CommunityIssued
 */
export interface CommunityIssuedEvent {
  name: "CommunityIssued";
  data: {
    funding?: number;
    meals?: number;
    amount?: bigint;
  };
}
    export type ContractEvent = FundedEvent | RolledEvent | RedeemedEvent | ScannerChangedEvent | CommunityIssuedEvent;
    