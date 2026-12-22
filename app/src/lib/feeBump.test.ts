import { Account, Contract, Keypair, Networks, Operation, SorobanDataBuilder, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { HighFees, messageFor } from "./errors";
import { feeBump, innerTransaction, needsFeeBump } from "./feeBump";

const WALL = "CDDK5GG36Z4UIXJ3KW2KEDAR5PL6E46GYHCAALRDB4TD3TKIUCJLW6TG";
const kp = Keypair.random();
const FEE = "7501757582"; // stroops: a wall's deploy, simulated on testnet on 2026-12-22

const built = () =>
  new TransactionBuilder(new Account(kp.publicKey(), "41"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(WALL).call("version"))
    .setTimeout(60)
    .build();
const auth = [
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Contract(WALL).address().toScAddress(), functionName: "version", args: [] }),
      ),
      subInvocations: [],
    }),
  }),
];
const sim = { minResourceFee: FEE, transactionData: new SorobanDataBuilder().setResourceFee(FEE), result: { auth, retval: xdr.ScVal.scvVoid() } };

describe("fees over the uint32 limit", () => {
  it("bump only when the resource fee and the base fee pass the limit", () => {
    expect(needsFeeBump("14520332")).toBe(false);
    expect(needsFeeBump("4294967195")).toBe(false);
    expect(needsFeeBump("4294967196")).toBe(true);
    expect(needsFeeBump(FEE)).toBe(true);
  });

  it("keep the call, its sequence number, resources and authorization, and pay outside", () => {
    const tx = built();
    const inner = innerTransaction(tx, sim, Networks.TESTNET);
    expect(inner.fee).toBe("100");
    expect(inner.sequence).toBe(tx.sequence);
    expect(inner.timeBounds).toEqual(tx.timeBounds);
    const env = inner.toEnvelope();
    if (env.type !== "envelopeTypeTx" || env.value.tx.ext.type !== "sorobanData") throw new Error("no resources");
    expect(env.value.tx.ext.value.resourceFee.toString()).toBe(FEE);
    expect((inner.operations[0] as Operation.InvokeHostFunction).auth).toHaveLength(1);

    inner.sign(kp);
    const bump = feeBump(inner, kp.publicKey(), Networks.TESTNET);
    expect(bump.fee).toBe((BigInt(FEE) + 200n).toString());
    expect(bump.feeSource).toBe(kp.publicKey());
    expect(kp.verify((bump.innerTransaction as Transaction).hash(), bump.innerTransaction.signatures[0].signature)).toBe(true);
  });

  it("say what is needed when the wallet can't cover it", () => {
    expect(messageFor(new HighFees(7_501_757_582n, 1_000_000_000n))).toContain("needs about 750 test XLM, and this wallet has 100.");
  });
});
