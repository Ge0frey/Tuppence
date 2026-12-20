
    /**
 * Struct: WallEntry
 */
export interface WallEntry {
  address: string;
  created: bigint;
  index: number;
  name: string;
  vendor: string;
}

/**
 * Event: WallCreated
 */
export interface WallCreatedEvent {
  name: "WallCreated";
  data: {
    index: number;
    address?: string;
    vendor?: string;
    name?: string;
  };
}

/**
 * Error Enum: FactoryError
 */
export const FactoryError = {
  /**
   * Price must be above 0, cap 1–200, name 1–32 bytes, expiry above 0.
   */
  1 : { message: "BadConfig" }
}

/**
 * Event: FleetUpgraded
 */
export interface FleetUpgradedEvent {
  name: "FleetUpgraded";
  data: {
    old_hash?: Uint8Array;
    new_hash?: Uint8Array;
  };
}
    export type ContractEvent = WallCreatedEvent | FleetUpgradedEvent;
    