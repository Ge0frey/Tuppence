// Testnet helpers for the scripts: Friendbot, Wasm uploads, deployments and
// contract clients built from the local Wasm (so walls deployed from the
// factory's executable reference get a typed client too).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BASE_FEE,
  contract,
  hash,
  Keypair,
  Operation,
  rpc,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { ROOT } from "./env.ts";

export const NET = {
  rpcUrl: process.env.VITE_RPC_URL || "https://soroban-testnet.stellar.org",
  passphrase: process.env.VITE_NETWORK_PASSPHRASE || "Test SDF Network ; September 2015",
  friendbot: "https://friendbot.stellar.org",
  explorer: process.env.VITE_EXPLORER_URL || "https://stellar.expert/explorer/testnet",
};

export const server = new rpc.Server(NET.rpcUrl);

export const WASM = {
  wall: join(ROOT, "contracts/target/wasm32v1-none/release/wall.wasm"),
  wallV2: join(ROOT, "contracts/target/fleet-v2/wasm32v1-none/release/wall.wasm"),
  factory: join(ROOT, "contracts/target/wasm32v1-none/release/wall_factory.wasm"),
  token: join(ROOT, "contracts/target/wasm32v1-none/release/demo_token.wasm"),
};

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Creates and funds the account with Friendbot; an existing account is left as is. */
export async function fund(pub: string): Promise<"funded" | "existed"> {
  try {
    await server.getAccount(pub);
    return "existed";
  } catch {
    /* not on the ledger yet */
  }
  for (let attempt = 1; attempt <= 4; attempt++) {
    const r = await fetch(`${NET.friendbot}/?addr=${encodeURIComponent(pub)}`);
    if (r.ok) return "funded";
    if (attempt === 4) throw new Error(`Friendbot refused ${pub}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 3000 * attempt));
  }
  throw new Error("unreachable");
}

/** Builds, simulates, signs and sends one operation; waits for the ledger. */
export async function submit(kp: Keypair, op: xdr.Operation): Promise<{ hash: string; returnValue?: xdr.ScVal }> {
  const account = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NET.passphrase })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new Error(`send failed (${sent.status}) for ${sent.hash}`);
  }
  const done = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ended ${done.status}`);
  return { hash: sent.hash, returnValue: done.returnValue };
}

/** The network's longest TTL for an entry, in ledgers (about 180 days on testnet). */
export const MAX_TTL = 3_110_400;

/**
 * Keeps a ledger entry live for the longest TTL when it has fallen below half of it.
 * A wall's own writes extend the code it runs, but code that nothing has run yet
 * (a fleet's next version) would otherwise expire with the network's minimum TTL.
 */
export async function extendEntry(kp: Keypair, key: xdr.LedgerKey): Promise<string | null> {
  const [{ entries }, { sequence }] = await Promise.all([server.getLedgerEntries(key), server.getLatestLedger()]);
  const liveUntil = entries[0]?.liveUntilLedgerSeq;
  if (liveUntil !== undefined && liveUntil - sequence >= MAX_TTL / 2) return null;
  const account = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NET.passphrase })
    .addOperation(Operation.extendFootprintTtl({ extendTo: MAX_TTL - 1 }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly([key]).build())
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error(`send failed (${sent.status}) for ${sent.hash}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ended ${done.status}`);
  return sent.hash;
}

/** Uploads a Wasm blob unless the ledger already holds it, and keeps its code entry live. Returns its hash (hex). */
export async function uploadWasm(kp: Keypair, path: string): Promise<{ wasmHash: string; tx?: string }> {
  const wasm = readFileSync(path);
  const wasmHash = toHex(hash(wasm));
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hash(wasm) }));
  const have = await server.getLedgerEntries(key);
  const tx = have.entries.length > 0 ? undefined : (await submit(kp, Operation.uploadContractWasm({ wasm }))).hash;
  await extendEntry(kp, key);
  return { wasmHash, tx };
}

function signer(kp: Keypair) {
  return { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, NET.passphrase) };
}

/** Deploys a contract from an uploaded Wasm hash, passing constructor args by name. */
export async function deploy(kp: Keypair, wasmHash: string, args: Record<string, unknown> | null): Promise<{ id: string; tx: string }> {
  const at = await contract.Client.deploy(args, {
    wasmHash,
    format: "hex",
    rpcUrl: NET.rpcUrl,
    networkPassphrase: NET.passphrase,
    ...signer(kp),
  });
  const sent = await at.signAndSend();
  const client = sent.result as contract.Client;
  return { id: client.options.contractId, tx: sent.sendTransactionResponse?.hash ?? "" };
}

/** A typed client for a deployed contract, from the local Wasm's spec. */
export async function clientFor(path: string, contractId: string, kp?: Keypair): Promise<contract.Client & Record<string, (...a: any[]) => Promise<contract.AssembledTransaction<any>>>> {
  return (await contract.Client.fromWasm(readFileSync(path), {
    contractId,
    rpcUrl: NET.rpcUrl,
    networkPassphrase: NET.passphrase,
    ...(kp ? signer(kp) : {}),
  })) as any;
}

/** Signs and sends a client call; returns its result and tx hash. */
export async function send<T>(at: contract.AssembledTransaction<T>): Promise<{ result: T; tx: string }> {
  const sent = await at.signAndSend();
  return { result: sent.result, tx: sent.sendTransactionResponse?.hash ?? "" };
}

export const explorerTx = (h: string) => `${NET.explorer}/tx/${h}`;
export const explorerContract = (id: string) => `${NET.explorer}/contract/${id}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retries a step on the RPC's transient errors (queue full, try again later, dropped connections). */
export async function retry<T>(what: string, step: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await step();
    } catch (e) {
      const msg = e instanceof Error ? e.message : JSON.stringify(e);
      const transient = (e as { code?: number })?.code === -32004 || /retry later|TRY_AGAIN_LATER|queue full|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|50[234]|not found after|Waited/i.test(msg);
      if (!transient || attempt >= 8) throw e;
      console.error(`· ${what}: ${msg.slice(0, 90)}; retrying in ${3 * attempt} s`);
      await sleep(3_000 * attempt);
    }
  }
}

/** Builds, signs and sends a transaction of classic operations (no contract call), then waits for it. */
export async function submitClassic(kp: Keypair, ops: xdr.Operation[]): Promise<string> {
  const account = await server.getAccount(kp.publicKey());
  const b = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NET.passphrase }).setTimeout(120);
  for (const op of ops) b.addOperation(op);
  const tx = b.build();
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error(`send failed (${sent.status}) for ${sent.hash}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ended ${done.status}`);
  return sent.hash;
}

/** The hash of a recent event on a wall (for a step that landed but whose reply was lost). */
export async function recentTx(wall: string, topics: xdr.ScVal[]): Promise<string> {
  const latest = (await server.getLatestLedger()).sequence;
  const r = await server.getEvents({ startLedger: latest - 3_000, filters: [{ type: "contract", contractIds: [wall], topics: [topics.map((t) => t.toXDR("base64"))] }], limit: 1 });
  return r.events[0]?.txHash ?? "";
}
