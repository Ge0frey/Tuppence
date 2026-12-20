// Who signs a transaction: a demo key kept in this browser, or the person's own
// wallet (F14), which signs in its own window and never shows us its key.
import type { Keypair } from "@stellar/stellar-sdk";

export interface WalletSigner {
  readonly kind: "wallet";
  /** The wallet's product name, as the wallet kit reports it. */
  readonly name: string;
  publicKey(): string;
  signTransaction(xdr: string, opts?: { networkPassphrase?: string; address?: string }): Promise<{ signedTxXdr: string; signerAddress?: string }>;
  signAuthEntry(entry: string, opts?: { networkPassphrase?: string; address?: string }): Promise<{ signedAuthEntry: string; signerAddress?: string }>;
}

export type Signer = Keypair | WalletSigner;

export const isWallet = (s: Signer | null | undefined): s is WalletSigner => !!s && (s as WalletSigner).kind === "wallet";

/** A wallet declined, was closed, or is set to another network. */
export class WalletRefused extends Error {}
