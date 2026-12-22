// Contract calls whose fee doesn't fit a normal transaction. A transaction's own fee
// field stops at a uint32 (about 429 XLM), and testnet's storage rent can push a call
// that writes new entries past it. A fee-bump transaction's fee is an int64, so the
// call goes inside one: the inner transaction bids only the base fee, and the outer one,
// paid by the same account, covers the storage.
import { Operation, TransactionBuilder, xdr, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import type { rpc } from "@stellar/stellar-sdk";

const MAX_TX_FEE = 4_294_967_295n;
const INCLUSION_FEE = 100n;

type Simulated = Pick<rpc.Api.SimulateTransactionSuccessResponse, "minResourceFee" | "transactionData" | "result">;

export const needsFeeBump = (minResourceFee: string) => BigInt(minResourceFee) + INCLUSION_FEE > MAX_TX_FEE;

/** The simulated call with its resources and authorization, unsigned, bidding only the base fee. */
export function innerTransaction(built: Transaction, sim: Simulated, networkPassphrase: string): Transaction {
  const call = built.operations[0] as Operation.InvokeHostFunction;
  // The SDK's builder adds the resource fee to the uint32 fee and refuses it, so the
  // resources are set on the envelope of a transaction built without them.
  const plain = TransactionBuilder.cloneFrom(built, { fee: INCLUSION_FEE.toString(), networkPassphrase })
    .clearOperations()
    .addOperation(Operation.invokeHostFunction({ func: call.func, auth: sim.result?.auth ?? [] }))
    .build();
  const envelope = xdr.TransactionEnvelope.fromXDR(plain.toXDR(), "base64");
  if (envelope.type !== "envelopeTypeTx") throw new Error("Expected a version 1 transaction.");
  const { sourceAccount, fee, seqNum, cond, memo, operations } = envelope.value.tx;
  const ext = xdr.TransactionExt.sorobanData(sim.transactionData.build());
  const tx = new xdr.Transaction({ sourceAccount, fee, seqNum, cond, memo, operations, ext });
  const withResources = xdr.TransactionEnvelope.envelopeTypeTx(new xdr.TransactionV1Envelope({ tx, signatures: [] }));
  return TransactionBuilder.fromXDR(withResources.toXDR("base64"), networkPassphrase) as Transaction;
}

/** Wraps the signed call; the outer fee is its resource fee plus the base fee for both transactions. */
export function feeBump(signedInner: Transaction, payer: string, networkPassphrase: string): FeeBumpTransaction {
  return TransactionBuilder.buildFeeBumpTransaction(payer, INCLUSION_FEE.toString(), signedInner, networkPassphrase);
}
