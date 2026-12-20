// Testnet access for the screens: typed contract clients, read calls with a
// timeout, and transactions that report their hash as soon as they're sent,
// so a slow confirmation can show "Still waiting" with a link.
import { Keypair, Operation, rpc, TransactionBuilder, BASE_FEE, xdr } from "@stellar/stellar-sdk";
import { basicNodeSigner, type AssembledTransaction } from "@stellar/stellar-sdk/contract";
import { config } from "../config";
import { Client as WallClient } from "../contracts/wall";
import { Client as FactoryClient } from "../contracts/wall_factory";
import { Client as TokenClient } from "../contracts/demo_token";
import { ContractError, contractCode, type Source } from "./errors";
import { clearPending, savePending } from "./pending";
import { isWallet, type Signer } from "./signer";

export const server = new rpc.Server(config.rpcUrl);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function signing(s: Signer) {
  if (!isWallet(s)) return { publicKey: s.publicKey(), ...basicNodeSigner(s, config.networkPassphrase) };
  return { publicKey: s.publicKey(), signTransaction: s.signTransaction, signAuthEntry: s.signAuthEntry };
}

function options(contractId: string, s?: Signer) {
  return {
    contractId,
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    ...(s ? signing(s) : {}),
  };
}

export const wallAt = (id: string, s?: Signer) => new WallClient(options(id, s));
export const factoryAt = (s?: Signer) => new FactoryClient(options(config.factoryId, s));
export const tokenAt = (id: string, s?: Signer) => new TokenClient(options(id, s));

export class TimeoutError extends Error {
  constructor(what: string) {
    super(`${what} timed out`);
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number, what = "request"): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new TimeoutError(what)), ms);
    p.then((v) => (clearTimeout(t), resolve(v)), (e) => (clearTimeout(t), reject(e)));
  });
}

function simulationFailure<T>(at: AssembledTransaction<T>, source: Source): Error | null {
  const sim = at.simulation;
  if (!sim || !rpc.Api.isSimulationError(sim)) return null;
  const code = contractCode(sim.error);
  return code !== null ? new ContractError(source, code) : new Error(sim.error);
}

/** A read-only call: simulated, never sent. */
export async function read<T>(call: Promise<AssembledTransaction<T>>, source: Source, ms = 10_000): Promise<T> {
  const at = await withTimeout(call, ms, "read");
  const failed = simulationFailure(at, source);
  if (failed) throw failed;
  return at.result;
}

export interface TxWatch {
  onHash?: (hash: string) => void;
  /** What is being sent, in the screen's words; given, a reload before the result can resume it. */
  label?: string;
  /** For a new wall, its name (see Pending). */
  wallName?: string;
  /** Fires once, 30 s after sending, if the ledger hasn't confirmed yet. */
  onSlow?: () => void;
}

export class TxFailed extends Error {
  readonly hash: string;
  constructor(hash: string, message: string) {
    super(message);
    this.hash = hash;
  }
}

export async function confirm(hash: string, watch: TxWatch = {}): Promise<rpc.Api.GetSuccessfulTransactionResponse> {
  const started = Date.now();
  let slow = false;
  for (;;) {
    let r: rpc.Api.GetTransactionResponse | null = null;
    try {
      r = await withTimeout(server.getTransaction(hash), 10_000, "getTransaction");
    } catch {
      /* a failed poll is retried below */
    }
    if (r?.status === "SUCCESS") return r;
    if (r?.status === "FAILED") throw new TxFailed(hash, "The transaction failed on the ledger.");
    if (!slow && Date.now() - started > 30_000) {
      slow = true;
      watch.onSlow?.();
    }
    if (Date.now() - started > 180_000) throw new TxFailed(hash, "No confirmation after 3 minutes.");
    await sleep(500);
  }
}

async function sendSigned(tx: Parameters<typeof server.sendTransaction>[0], watch: TxWatch) {
  let sent = await withTimeout(server.sendTransaction(tx), 15_000, "send");
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 3; i++) {
    await sleep(1_500 * (i + 1));
    sent = await withTimeout(server.sendTransaction(tx), 15_000, "send");
  }
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
    throw new TxFailed(sent.hash, `The network refused the transaction (${sent.status}).`);
  }
  watch.onHash?.(sent.hash);
  if (watch.label) savePending({ hash: sent.hash, label: watch.label, path: location.pathname, at: Date.now(), wallName: watch.wallName });
  try {
    return { hash: sent.hash, done: await confirm(sent.hash, watch) };
  } finally {
    clearPending(sent.hash);
  }
}

/** Signs and sends a contract call whose client holds the signer. */
export async function sendTx<T>(call: Promise<AssembledTransaction<T>>, source: Source, watch: TxWatch = {}): Promise<{ result: T; hash: string }> {
  const at = await withTimeout(call, 15_000, "simulation");
  const failed = simulationFailure(at, source);
  if (failed) throw failed;
  await at.sign();
  const { hash, done } = await sendSigned(at.signed!, watch);
  const result = done.returnValue ? at.options.parseResultXdr(done.returnValue as xdr.ScVal) : (undefined as T);
  return { result, hash };
}

/** Creates a testnet account funded from an existing one (one Friendbot call per browser). */
export async function createAccountFrom(funder: Signer, destination: string, startingBalance = "100", watch: TxWatch = {}): Promise<string> {
  const account = await withTimeout(server.getAccount(funder.publicKey()), 10_000, "account");
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(Operation.createAccount({ destination, startingBalance }))
    .setTimeout(isWallet(funder) ? 300 : 60)
    .build();
  if (!isWallet(funder)) {
    tx.sign(funder as Keypair);
    return (await sendSigned(tx, watch)).hash;
  }
  const { signedTxXdr } = await funder.signTransaction(tx.toXDR(), { networkPassphrase: config.networkPassphrase, address: funder.publicKey() });
  return (await sendSigned(TransactionBuilder.fromXDR(signedTxXdr, config.networkPassphrase), watch)).hash;
}
