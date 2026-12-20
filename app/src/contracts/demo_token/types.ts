
    /**
 * Event: Burn
 */
export interface BurnEvent {
  name: "Burn";
  data: {
    from: string;
    amount: bigint;
  };
}

/**
 * Event: Mint
 */
export interface MintEvent {
  name: "Mint";
  data: {
    to: string;
    amount: bigint;
  };
}

/**
 * Event: Approve
 */
export interface ApproveEvent {
  name: "Approve";
  data: {
    from: string;
    spender: string;
    amount: bigint;
    live_until_ledger: number;
  };
}

/**
 * Event: Transfer
 */
export interface TransferEvent {
  name: "Transfer";
  data: {
    from: string;
    to: string;
    amount: bigint;
  };
}

/**
 * Error Enum: TokenError
 */
export const TokenError = {
  1 : { message: "FaucetLimit" },
  2 : { message: "InsufficientBalance" },
  3 : { message: "InsufficientAllowance" },
  4 : { message: "NegativeAmount" },
  5 : { message: "BadExpiration" }
}
    export type ContractEvent = BurnEvent | MintEvent | ApproveEvent | TransferEvent;
    