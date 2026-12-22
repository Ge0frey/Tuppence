// A stand-in for the Freighter (now Varial) browser extension, for tests only. It
// answers the page's window messages the way the extension does and signs with a test
// key held in the test process. The app's wallet code (Stellar Wallets Kit and
// @stellar/freighter-api) runs unchanged.
import { FeeBumpTransaction, Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { BrowserContext } from "@playwright/test";

export interface StandIn {
  /** Calls signed so far; the fee bump around a call, needed when testnet's fees are high, isn't counted. */
  signed: number;
  /** While true, the next signing request is declined, as a person would decline it. */
  decline: boolean;
}

export async function installWalletStandIn(ctx: BrowserContext, kp: Keypair, passphrase: string): Promise<StandIn> {
  const state: StandIn = { signed: 0, decline: false };
  await ctx.exposeBinding("__standInSign", async (_source, xdr: string, asked: string) => {
    if (state.decline) return { apiError: { code: -4, message: "The user rejected this request." } };
    if (asked && asked !== passphrase) return { apiError: { code: -3, message: "network mismatch" } };
    const tx = TransactionBuilder.fromXDR(xdr, passphrase);
    tx.sign(kp);
    if (!(tx instanceof FeeBumpTransaction)) state.signed++;
    return { signedTransaction: tx.toXDR(), signerAddress: kp.publicKey() };
  });
  await ctx.addInitScript(
    ({ pub, passphrase }) => {
      const w = window as unknown as { freighter: boolean; __standInSign: (xdr: string, p: string) => Promise<Record<string, unknown>> };
      w.freighter = true;
      const network = passphrase.startsWith("Test SDF Network") ? "TESTNET" : "PUBLIC";
      window.addEventListener("message", async (ev) => {
        const d = ev.data;
        if (ev.source !== window || d?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        let reply: Record<string, unknown>;
        switch (d.type) {
          case "REQUEST_CONNECTION_STATUS":
            reply = { isConnected: true };
            break;
          case "REQUEST_ALLOWED_STATUS":
          case "SET_ALLOWED_STATUS":
            reply = { isAllowed: true };
            break;
          case "REQUEST_ACCESS":
          case "REQUEST_PUBLIC_KEY":
            reply = { publicKey: pub };
            break;
          case "REQUEST_NETWORK":
          case "REQUEST_NETWORK_DETAILS":
            reply = { network, networkPassphrase: passphrase, networkDetails: { network, networkName: network, networkUrl: "", networkPassphrase: passphrase } };
            break;
          case "SUBMIT_TRANSACTION":
            reply = await w.__standInSign(d.transactionXdr, d.networkPassphrase ?? "");
            break;
          default:
            reply = { apiError: { code: -3, message: `The stand-in doesn't answer ${d.type}` } };
        }
        window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: d.messageId, ...reply }, window.location.origin);
      });
    },
    { pub: kp.publicKey(), passphrase },
  );
  return state;
}
