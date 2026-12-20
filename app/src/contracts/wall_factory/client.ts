import {WallEntry, ContractEvent} from './types.js';
import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  admin(options?: MethodOptions): Promise<AssembledTransaction<string>>;
  /**
   * Walls `start`, `start + 1`, … (1-based), at most `limit` and 50.
   */
  walls(args: { start: number; limit: number }, options?: MethodOptions): Promise<AssembledTransaction<Array<WallEntry>>>;
  /**
   * The Wasm hash every wall currently runs.
   */
  wall_hash(options?: MethodOptions): Promise<AssembledTransaction<Uint8Array>>;
  wall_count(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  /**
   * F1: deploys the vendor's own wall from the shared "wall" reference and
   * lists it. Returns the wall's address.
   */
  create_wall(args: { vendor: string | Address; token: string | Address; name: string; meal_price: bigint; daily_cap: number; expiry_secs: bigint }, options?: MethodOptions): Promise<AssembledTransaction<string>>;
  /**
   * F12: points the "wall" reference at new code, so every wall runs it
   * from its next call. `new_wasm_hash` must already be uploaded.
   */
  upgrade_walls(args: { new_wasm_hash: Uint8Array }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAQAAAAAAAAAAAAAACVdhbGxFbnRyeQAAAAAAAAUAAAAAAAAAB2FkZHJlc3MAAAAAEwAAAAAAAAAHY3JlYXRlZAAAAAAGAAAAAAAAAAVpbmRleAAAAAAAAAQAAAAAAAAABG5hbWUAAAAQAAAAAAAAAAZ2ZW5kb3IAAAAAABM=", "AAAAAAAAAAAAAAAFYWRtaW4AAAAAAAAAAAAAAQAAABM=", "AAAAAAAAAEJXYWxscyBgc3RhcnRgLCBgc3RhcnQgKyAxYCwg4oCmICgxLWJhc2VkKSwgYXQgbW9zdCBgbGltaXRgIGFuZCA1MC4AAAAAAAV3YWxscwAAAAAAAAIAAAAAAAAABXN0YXJ0AAAAAAAABAAAAAAAAAAFbGltaXQAAAAAAAAEAAAAAQAAA+oAAAfQAAAACVdhbGxFbnRyeQAAAA==", "AAAABQAAAAAAAAAAAAAAC1dhbGxDcmVhdGVkAAAAAAEAAAAMd2FsbF9jcmVhdGVkAAAABAAAAAAAAAAFaW5kZXgAAAAAAAAEAAAAAQAAAAAAAAAHYWRkcmVzcwAAAAATAAAAAAAAAAAAAAAGdmVuZG9yAAAAAAATAAAAAAAAAAAAAAAEbmFtZQAAABAAAAAAAAAAAg==", "AAAABAAAAAAAAAAAAAAADEZhY3RvcnlFcnJvcgAAAAEAAABGUHJpY2UgbXVzdCBiZSBhYm92ZSAwLCBjYXAgMeKAkzIwMCwgbmFtZSAx4oCTMzIgYnl0ZXMsIGV4cGlyeSBhYm92ZSAwLgAAAAAACUJhZENvbmZpZwAAAAAAAAE=", "AAAABQAAAAAAAAAAAAAADUZsZWV0VXBncmFkZWQAAAAAAAABAAAADmZsZWV0X3VwZ3JhZGVkAAAAAAACAAAAAAAAAAhvbGRfaGFzaAAAA+4AAAAgAAAAAAAAAAAAAAAIbmV3X2hhc2gAAAPuAAAAIAAAAAAAAAAC", "AAAAAAAAAChUaGUgV2FzbSBoYXNoIGV2ZXJ5IHdhbGwgY3VycmVudGx5IHJ1bnMuAAAACXdhbGxfaGFzaAAAAAAAAAAAAAABAAAD7gAAACA=", "AAAAAAAAAAAAAAAKd2FsbF9jb3VudAAAAAAAAAAAAAEAAAAE", "AAAAAAAAAGxGMTogZGVwbG95cyB0aGUgdmVuZG9yJ3Mgb3duIHdhbGwgZnJvbSB0aGUgc2hhcmVkICJ3YWxsIiByZWZlcmVuY2UgYW5kCmxpc3RzIGl0LiBSZXR1cm5zIHRoZSB3YWxsJ3MgYWRkcmVzcy4AAAALY3JlYXRlX3dhbGwAAAAABgAAAAAAAAAGdmVuZG9yAAAAAAATAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAABG5hbWUAAAAQAAAAAAAAAAptZWFsX3ByaWNlAAAAAAALAAAAAAAAAAlkYWlseV9jYXAAAAAAAAAEAAAAAAAAAAtleHBpcnlfc2VjcwAAAAAGAAAAAQAAABM=", "AAAAAAAAACpgd2FsbF93YXNtX2hhc2hgIG11c3QgYWxyZWFkeSBiZSB1cGxvYWRlZC4AAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAAAgAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAA53YWxsX3dhc21faGFzaAAAAAAD7gAAACAAAAAA", "AAAAAAAAAIFGMTI6IHBvaW50cyB0aGUgIndhbGwiIHJlZmVyZW5jZSBhdCBuZXcgY29kZSwgc28gZXZlcnkgd2FsbCBydW5zIGl0CmZyb20gaXRzIG5leHQgY2FsbC4gYG5ld193YXNtX2hhc2hgIG11c3QgYWxyZWFkeSBiZSB1cGxvYWRlZC4AAAAAAAANdXBncmFkZV93YWxscwAAAAAAAAEAAAAAAAAADW5ld193YXNtX2hhc2gAAAAAAAPuAAAAIAAAAAA="]),
      options
    );
  }

   static deploy<T = Client>(args: { admin: string | Address; wall_wasm_hash: Uint8Array }, options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    admin : this.txFromJson<string>,  walls : this.txFromJson<Array<WallEntry>>,  wall_hash : this.txFromJson<Uint8Array>,  wall_count : this.txFromJson<number>,  create_wall : this.txFromJson<string>,  upgrade_walls : this.txFromJson<void>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

  /**
   * Parse a raw contract event (topics + data) into a typed {@link ContractEvent}.
   */
  parseEvent(topics: xdr.ScVal[] | string[], data: xdr.ScVal | string): ContractEvent | undefined {
    return this.spec.parseEvent(topics, data) as ContractEvent | undefined;
  }
  /**
   * Build a topics filter row for the "WallCreated" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  wallCreatedEventFilter(topicValues?: { index?: number }): string[] {
    return this.spec.eventTopicFilter("WallCreated", topicValues);
  }
  /**
   * Build a topics filter row for the "FleetUpgraded" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  fleetUpgradedEventFilter(): string[] {
    return this.spec.eventTopicFilter("FleetUpgraded");
  }
}