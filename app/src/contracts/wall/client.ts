import {WallConfig, PosterView, ContractEvent} from './types.js';
import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * F2: a donor pays for 1–10 meals; they take the next free slots,
   * spilling onto a new poster at 64. Returns the funding id.
   */
  fund(args: { donor: string | Address; meals: number; name: string; note: string }, options?: MethodOptions): Promise<AssembledTransaction<number>>;
  config(options?: MethodOptions): Promise<AssembledTransaction<WallConfig>>;
  /**
   * F4 and F6: the vendor or a paired scanner spends one funded slot, once,
   * under the daily cap. The meal price always goes to the vendor.
   */
  redeem(args: { by: string | Address; poster: number; slot: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  version(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  /**
   * F11: pair a scanner key that may redeem under the cap. It can never
   * withdraw: payouts always go to the vendor.
   */
  add_scanner(args: { scanner: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * A poster with every funding record its slots point at.
   */
  poster_view(args: { poster: number }, options?: MethodOptions): Promise<AssembledTransaction<PosterView>>;
  /**
   * F10: anyone may move a poster's expired, unspent slots into the
   * community pot. Returns how many slots moved.
   */
  roll_expired(args: { poster: number }, options?: MethodOptions): Promise<AssembledTransaction<number>>;
  /**
   * F11: revoke a scanner; its next redemption fails with NotAuthorized.
   */
  remove_scanner(args: { scanner: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * F10: the vendor reissues pot value as community tabs, never as money.
   * Returns the funding id of the new tabs.
   */
  issue_community(args: { meals: number }, options?: MethodOptions): Promise<AssembledTransaction<number>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAAHtGMjogYSBkb25vciBwYXlzIGZvciAx4oCTMTAgbWVhbHM7IHRoZXkgdGFrZSB0aGUgbmV4dCBmcmVlIHNsb3RzLApzcGlsbGluZyBvbnRvIGEgbmV3IHBvc3RlciBhdCA2NC4gUmV0dXJucyB0aGUgZnVuZGluZyBpZC4AAAAABGZ1bmQAAAAEAAAAAAAAAAVkb25vcgAAAAAAABMAAAAAAAAABW1lYWxzAAAAAAAABAAAAAAAAAAEbmFtZQAAABAAAAAAAAAABG5vdGUAAAAQAAAAAQAAAAQ=", "AAAAAQAAAAAAAAAAAAAABFNsb3QAAAADAAAAAAAAAAlmdW5kZWRfYXQAAAAAAAAGAAAAAAAAAAdmdW5kaW5nAAAAAAQAAABJRGF5IG51bWJlciBvZiB0aGUgcmVkZW1wdGlvbjsgbWVhbmluZ2Z1bCBvbmx5IHdoZW4gdGhlIHNsb3QncyBiaXQgaXMgc2V0LgAAAAAAAAxyZWRlZW1lZF9kYXkAAAAE", "AAAAAAAAAAAAAAAGY29uZmlnAAAAAAAAAAAAAQAAB9AAAAAKV2FsbENvbmZpZwAA", "AAAAAAAAAIZGNCBhbmQgRjY6IHRoZSB2ZW5kb3Igb3IgYSBwYWlyZWQgc2Nhbm5lciBzcGVuZHMgb25lIGZ1bmRlZCBzbG90LCBvbmNlLAp1bmRlciB0aGUgZGFpbHkgY2FwLiBUaGUgbWVhbCBwcmljZSBhbHdheXMgZ29lcyB0byB0aGUgdmVuZG9yLgAAAAAABnJlZGVlbQAAAAAAAwAAAAAAAAACYnkAAAAAABMAAAAAAAAABnBvc3RlcgAAAAAABAAAAAAAAAAEc2xvdAAAAAQAAAAA", "AAAAAAAAAAAAAAAHdmVyc2lvbgAAAAAAAAAAAQAAAAQ=", "AAAAAQAAAAAAAAAAAAAABlBvc3RlcgAAAAAABgAAAAAAAAAGZmlsbGVkAAAAAAAEAAAAAAAAAAJpZAAAAAAABAAAAAAAAAAFbW92ZWQAAAAAAAAGAAAAAAAAAAVwcmljZQAAAAAAAAsAAAAAAAAACHJlZGVlbWVkAAAABgAAAAAAAAAFc2xvdHMAAAAAAAPqAAAH0AAAAARTbG90", "AAAABQAAAAAAAAAAAAAABkZ1bmRlZAAAAAAAAQAAAAZmdW5kZWQAAAAAAAYAAAAAAAAAB2Z1bmRpbmcAAAAABAAAAAEAAAAAAAAABWRvbm9yAAAAAAAAEwAAAAAAAAAAAAAABnBvc3RlcgAAAAAABAAAAAAAAAAAAAAACmZpcnN0X3Nsb3QAAAAAAAQAAAAAAAAAAAAAAAVjb3VudAAAAAAAAAQAAAAAAAAAAAAAAAljb21tdW5pdHkAAAAAAAABAAAAAAAAAAI=", "AAAABQAAAAAAAAAAAAAABlJvbGxlZAAAAAAAAQAAAAZyb2xsZWQAAAAAAAMAAAAAAAAABnBvc3RlcgAAAAAABAAAAAEAAAAAAAAABWNvdW50AAAAAAAABAAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC", "AAAAAQAAAAAAAAAAAAAAB0Z1bmRpbmcAAAAACQAAAAAAAAACYXQAAAAAAAYAAAAuVHJ1ZSBmb3IgdGFicyByZWlzc3VlZCBmcm9tIHRoZSBjb21tdW5pdHkgcG90LgAAAAAACWNvbW11bml0eQAAAAAAAAEAAAAAAAAABWNvdW50AAAAAAAABAAAAAAAAAAFZG9ub3IAAAAAAAATAAAAAAAAAApmaXJzdF9zbG90AAAAAAAEAAAAAAAAAAJpZAAAAAAABAAAAAAAAAAEbmFtZQAAABAAAAAAAAAABG5vdGUAAAAQAAAAAAAAAAZwb3N0ZXIAAAAAAAQ=", "AAAABQAAAAAAAAAAAAAACFJlZGVlbWVkAAAAAQAAAAhyZWRlZW1lZAAAAAUAAAAAAAAABnBvc3RlcgAAAAAABAAAAAEAAAAAAAAABHNsb3QAAAAEAAAAAQAAAAAAAAAHZnVuZGluZwAAAAAEAAAAAAAAAAAAAAADZGF5AAAAAAQAAAAAAAAAAAAAAAJieQAAAAAAEwAAAAAAAAAC", "AAAABAAAAAAAAAAAAAAACVdhbGxFcnJvcgAAAAAAAAwAAAA2VGhlIHNpZ25lciBpcyBuZWl0aGVyIHRoZSB2ZW5kb3Igbm9yIGEgcGFpcmVkIHNjYW5uZXIuAAAAAAANTm90QXV0aG9yaXplZAAAAAAAAAEAAAAmVGhlIHBvc3RlciBkb2Vzbid0IGV4aXN0IG9uIHRoaXMgd2FsbC4AAAAAAAlCYWRQb3N0ZXIAAAAAAAACAAAAIVRoZSBzbG90IGhhcyBub3QgYmVlbiBmdW5kZWQgeWV0LgAAAAAAAAlOb3RGdW5kZWQAAAAAAAADAAAAHlRoZSBzbG90IHdhcyBhbHJlYWR5IHJlZGVlbWVkLgAAAAAAD0FscmVhZHlSZWRlZW1lZAAAAAAEAAAAOlRoZSBzbG90IGV4cGlyZWQgYW5kIGl0cyB2YWx1ZSBtb3ZlZCB0byB0aGUgY29tbXVuaXR5IHBvdC4AAAAAAAdFeHBpcmVkAAAAAAUAAAAqVG9kYXkncyByZWRlbXB0aW9ucyByZWFjaGVkIHRoZSBkYWlseSBjYXAuAAAAAAAPRGFpbHlDYXBSZWFjaGVkAAAAAAYAAAA+TWVhbHMgbXVzdCBiZSAx4oCTMTAgcGVyIGZ1bmRpbmcgKDHigJM2NCBwZXIgY29tbXVuaXR5IGlzc3VlKS4AAAAAAAlCYWRBbW91bnQAAAAAAAAHAAAAKU5hbWUgb3ZlciAyNCBieXRlcyBvciBub3RlIG92ZXIgODAgYnl0ZXMuAAAAAAAAC1RleHRUb29Mb25nAAAAAAgAAAAiTm8gc2xvdCBvbiB0aGUgcG9zdGVyIGhhcyBleHBpcmVkLgAAAAAADU5vdGhpbmdUb1JvbGwAAAAAAAAJAAAAJlRoZSBwb3QgZG9lc24ndCBjb3ZlciB0aGF0IG1hbnkgbWVhbHMuAAAAAAALUG90VG9vU21hbGwAAAAACgAAAEZQcmljZSBtdXN0IGJlIGFib3ZlIDAsIGNhcCAx4oCTMjAwLCBuYW1lIDHigJMzMiBieXRlcywgZXhwaXJ5IGFib3ZlIDAuAAAAAAAJQmFkQ29uZmlnAAAAAAAACwAAACxUaGUgZG9ub3IncyBiYWxhbmNlIGRvZXNuJ3QgY292ZXIgdGhlIG1lYWxzLgAAAAtUb29GZXdGdW5kcwAAAAAM", "AAAAAAAAAG5GMTE6IHBhaXIgYSBzY2FubmVyIGtleSB0aGF0IG1heSByZWRlZW0gdW5kZXIgdGhlIGNhcC4gSXQgY2FuIG5ldmVyCndpdGhkcmF3OiBwYXlvdXRzIGFsd2F5cyBnbyB0byB0aGUgdmVuZG9yLgAAAAAAC2FkZF9zY2FubmVyAAAAAAEAAAAAAAAAB3NjYW5uZXIAAAAAEwAAAAA=", "AAAAAAAAADZBIHBvc3RlciB3aXRoIGV2ZXJ5IGZ1bmRpbmcgcmVjb3JkIGl0cyBzbG90cyBwb2ludCBhdC4AAAAAAAtwb3N0ZXJfdmlldwAAAAABAAAAAAAAAAZwb3N0ZXIAAAAAAAQAAAABAAAH0AAAAApQb3N0ZXJWaWV3AAA=", "AAAAAQAAAEJBIHBvc3RlciB3aXRoIHRoZSBmdW5kaW5nIHJlY29yZHMgaXRzIHNsb3RzIHBvaW50IGF0LCBpbiBvbmUgcmVhZC4AAAAAAAAAAAAKUG9zdGVyVmlldwAAAAAAAgAAAAAAAAAIZnVuZGluZ3MAAAPqAAAH0AAAAAdGdW5kaW5nAAAAAAAAAAAGcG9zdGVyAAAAAAfQAAAABlBvc3RlcgAA", "AAAAAQAAAAAAAAAAAAAACldhbGxDb25maWcAAAAAAAwAAAAAAAAACWRhaWx5X2NhcAAAAAAAAAQAAAA+RGF5IG51bWJlciAoVVRDIGRheXMgc2luY2UgMTk3MCkgdGhhdCBgcmVkZWVtZWRfdG9kYXlgIGNvdW50cy4AAAAAAANkYXkAAAAABAAAAAAAAAALZXhwaXJ5X3NlY3MAAAAABgAAAAAAAAANZnVuZGluZ19jb3VudAAAAAAAAAQAAAAAAAAACm1lYWxfcHJpY2UAAAAAAAsAAAAAAAAABG5hbWUAAAAQAAAAQFBvc3RlcnMgMS4uPXBvc3Rlcl9jb3VudCBleGlzdDsgdGhlIGxhc3Qgb25lIHRha2VzIG5ldyBmdW5kaW5ncy4AAAAMcG9zdGVyX2NvdW50AAAABAAAAAAAAAADcG90AAAAAAsAAAAAAAAADnJlZGVlbWVkX3RvZGF5AAAAAAAEAAAAAAAAAAhzY2FubmVycwAAA+oAAAATAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAABnZlbmRvcgAAAAAAEw==", "AAAAAAAAAGxGMTA6IGFueW9uZSBtYXkgbW92ZSBhIHBvc3RlcidzIGV4cGlyZWQsIHVuc3BlbnQgc2xvdHMgaW50byB0aGUKY29tbXVuaXR5IHBvdC4gUmV0dXJucyBob3cgbWFueSBzbG90cyBtb3ZlZC4AAAAMcm9sbF9leHBpcmVkAAAAAQAAAAAAAAAGcG9zdGVyAAAAAAAEAAAAAQAAAAQ=", "AAAAAAAAAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAYAAAAAAAAABnZlbmRvcgAAAAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAARuYW1lAAAAEAAAAAAAAAAKbWVhbF9wcmljZQAAAAAACwAAAAAAAAAJZGFpbHlfY2FwAAAAAAAABAAAAAAAAAALZXhwaXJ5X3NlY3MAAAAABgAAAAA=", "AAAAAAAAAERGMTE6IHJldm9rZSBhIHNjYW5uZXI7IGl0cyBuZXh0IHJlZGVtcHRpb24gZmFpbHMgd2l0aCBOb3RBdXRob3JpemVkLgAAAA5yZW1vdmVfc2Nhbm5lcgAAAAAAAQAAAAAAAAAHc2Nhbm5lcgAAAAATAAAAAA==", "AAAAAAAAAG1GMTA6IHRoZSB2ZW5kb3IgcmVpc3N1ZXMgcG90IHZhbHVlIGFzIGNvbW11bml0eSB0YWJzLCBuZXZlciBhcyBtb25leS4KUmV0dXJucyB0aGUgZnVuZGluZyBpZCBvZiB0aGUgbmV3IHRhYnMuAAAAAAAAD2lzc3VlX2NvbW11bml0eQAAAAABAAAAAAAAAAVtZWFscwAAAAAAAAQAAAABAAAABA==", "AAAABQAAAAAAAAAAAAAADlNjYW5uZXJDaGFuZ2VkAAAAAAABAAAAD3NjYW5uZXJfY2hhbmdlZAAAAAACAAAAAAAAAAdzY2FubmVyAAAAABMAAAABAAAAAAAAAAVhZGRlZAAAAAAAAAEAAAAAAAAAAg==", "AAAABQAAAAAAAAAAAAAAD0NvbW11bml0eUlzc3VlZAAAAAABAAAAEGNvbW11bml0eV9pc3N1ZWQAAAADAAAAAAAAAAdmdW5kaW5nAAAAAAQAAAAAAAAAAAAAAAVtZWFscwAAAAAAAAQAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg=="]),
      options
    );
  }

   static deploy<T = Client>(args: { vendor: string | Address; token: string | Address; name: string; meal_price: bigint; daily_cap: number; expiry_secs: bigint }, options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    fund : this.txFromJson<number>,  config : this.txFromJson<WallConfig>,  redeem : this.txFromJson<void>,  version : this.txFromJson<number>,  add_scanner : this.txFromJson<void>,  poster_view : this.txFromJson<PosterView>,  roll_expired : this.txFromJson<number>,  remove_scanner : this.txFromJson<void>,  issue_community : this.txFromJson<number>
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
   * Build a topics filter row for the "Funded" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  fundedEventFilter(topicValues?: { funding?: number }): string[] {
    return this.spec.eventTopicFilter("Funded", topicValues);
  }
  /**
   * Build a topics filter row for the "Rolled" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  rolledEventFilter(topicValues?: { poster?: number }): string[] {
    return this.spec.eventTopicFilter("Rolled", topicValues);
  }
  /**
   * Build a topics filter row for the "Redeemed" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  redeemedEventFilter(topicValues?: { poster?: number; slot?: number }): string[] {
    return this.spec.eventTopicFilter("Redeemed", topicValues);
  }
  /**
   * Build a topics filter row for the "ScannerChanged" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  scannerChangedEventFilter(topicValues?: { scanner?: string | Address }): string[] {
    return this.spec.eventTopicFilter("ScannerChanged", topicValues);
  }
  /**
   * Build a topics filter row for the "CommunityIssued" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  communityIssuedEventFilter(): string[] {
    return this.spec.eventTopicFilter("CommunityIssued");
  }
}