// Testnet access for the screens: typed contract clients, read calls with a
// timeout, and transactions that report their hash as soon as they're sent,
// so a slow confirmation can show "Still waiting" with a link.
import { Keypair, Operation, rpc, TransactionBuilder, BASE_FEE, xdr, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { basicNodeSigner, type AssembledTransaction } from "@stellar/stellar-sdk/contract";
import { config } from "../config";
import { Client as WallClient } from "../contracts/wall";
import { Client as FactoryClient } from "../contracts/wall_factory";
import { Client as TokenClient } from "../contracts/demo_token";
import { ContractError, contractCode, HighFees, type Source } from "./errors";
import { feeBump, innerTransaction, needsFeeBump } from "./feeBump";
import { clearPending, savePending } from "./pending";
import { isWallet, WalletRefused, type Signer } from "./signer";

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
    // A signed call is simulated by `prepare`, which can handle a fee over the uint32 limit.
    ...(s ? { ...signing(s), simulate: false } : {}),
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

type Call<T> = AssembledTransaction<T>;

/** The simulation, when its fee is more than a normal transaction can carry. */
function overLimit<T>(at: Call<T>): rpc.Api.SimulateTransactionSuccessResponse | null {
  const sim = at.simulation;
  return sim && rpc.Api.isSimulationSuccess(sim) && needsFeeBump(sim.minResourceFee) ? sim : null;
}

/** Simulates a call made with a signer's client, once; `sendTx` does it too if the caller hasn't. */
export async function prepare<T>(call: Promise<Call<T>>): Promise<Call<T>> {
  const at = await call;
  if (at.simulation) return at;
  try {
    await at.simulate();
  } catch (e) {
    // The SDK keeps the simulation, then refuses to build a fee over the limit.
    if (!overLimit(at)) throw e;
  }
  return at;
}

/** Signs a call as the inner part of a fee bump, then the fee bump: two signatures, one transaction sent. */
async function signFeeBump<T>(at: Call<T>, sim: rpc.Api.SimulateTransactionSuccessResponse): Promise<FeeBumpTransaction> {
  const { publicKey, signTransaction } = at.options;
  if (!publicKey || typeof signTransaction !== "function") throw new Error("No signer for this transaction.");
  const account = await withTimeout(server.getAccountEntry(publicKey), 10_000, "account");
  if (BigInt(account.balance) < BigInt(sim.minResourceFee) + 10_000_000n) throw new HighFees(BigInt(sim.minResourceFee), BigInt(account.balance));
  const passphrase = config.networkPassphrase;
  const sign = async <X extends Transaction | FeeBumpTransaction>(tx: X) =>
    TransactionBuilder.fromXDR((await signTransaction(tx.toXDR(), { networkPassphrase: passphrase, address: publicKey })).signedTxXdr, passphrase) as X;
  const inner = await sign(innerTransaction(at.built as Transaction, sim, passphrase));
  try {
    return await sign(feeBump(inner, publicKey, passphrase));
  } catch (e) {
    if (!(e instanceof WalletRefused)) throw e;
    throw new WalletRefused(`Testnet’s storage fees are unusually high, so your wallet has to approve this twice. ${e.message} You can use a demo wallet instead.`);
  }
}

/** Signs and sends a contract call whose client holds the signer. */
export async function sendTx<T>(call: Promise<Call<T>>, source: Source, watch: TxWatch = {}): Promise<{ result: T; hash: string }> {
  const at = await withTimeout(prepare(call), 15_000, "simulation");
  const failed = simulationFailure(at, source);
  if (failed) throw failed;
  const heavy = overLimit(at);
  if (!heavy) await at.sign();
  const { hash, done } = await sendSigned(heavy ? await signFeeBump(at, heavy) : at.signed!, watch);
  const result = done.returnValue ? at.options.parseResultXdr(done.returnValue as xdr.ScVal) : (undefined as T);
  return { result, hash };
}

/** Creates a testnet account funded from an existing one (one Friendbot call per browser). */
export async function createAccountFrom(funder: Signer, destination: string, startingBalance: string, watch: TxWatch = {}): Promise<string> {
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
