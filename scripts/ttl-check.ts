// TTL check: every ledger entry the demo depends on, with how long it stays live.
//
//   node scripts/ttl-check.ts [--days 30] [--json out.json] [WALL_ID ...]
//
// Checks the factory (instance, code, its "wall" executable reference and the
// wasm that reference names, every registry entry), the demo token (instance,
// code), the configured showcase and USDC walls plus any wall IDs given
// (instance, every poster and funding entry, the wall's token balance), and the
// fleet upgrade proof's factory and walls, which the proof page reads live. An
// entry passes when it stays live for at least --days more days. Read-only:
// it signs nothing. Exits 1 when any entry is missing or falls short.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Address, xdr } from "@stellar/stellar-sdk";
import cfg from "../app/src/config/testnet.json" with { type: "json" };
import { clientFor, server, WASM } from "./lib/chain.ts";
import { ROOT } from "./lib/env.ts";

const LEDGER_SECONDS = 5; // average testnet close time, used only to turn ledgers into days

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const minDays = Number(flag("--days") ?? 30);
const jsonOut = flag("--json");
const extraWalls = args.filter((a) => /^C[A-Z2-7]{55}$/.test(a));

type Row = { what: string; liveUntil: number | null; daysLeft: number | null; ok: boolean };

const dataKey = (contract: string, key: xdr.ScVal, persistent = true) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key,
      durability: persistent ? xdr.ContractDataDurability.persistent : xdr.ContractDataDurability.temporary,
    }),
  );
const codeKey = (hashHex: string) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hashHex, "hex") }));
const instanceKey = (contract: string) => dataKey(contract, xdr.ScVal.scvLedgerKeyContractInstance());
const enumKey = (variant: string, ...fields: xdr.ScVal[]) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant), ...fields]);

const plain = (o: unknown): any =>
  JSON.parse(JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v)));

const latest = (await server.getLatestLedger()).sequence;
const rows: Row[] = [];

/** Reads entries in batches (the RPC takes up to 200 keys a call) and records each one's TTL. */
async function check(items: { what: string; key: xdr.LedgerKey }[]) {
  const found = new Map<string, { liveUntil: number; val: any }>();
  for (let i = 0; i < items.length; i += 200) {
    const batch = items.slice(i, i + 200);
    const res = await server.getLedgerEntries(...batch.map((b) => b.key));
    for (const e of res.entries) found.set(e.key.toXDR("base64"), { liveUntil: e.liveUntilLedgerSeq ?? 0, val: plain(e.val.toXdrObject()) });
  }
  return items.map(({ what, key }) => {
    const hit = found.get(key.toXDR("base64"));
    const liveUntil = hit ? hit.liveUntil : null;
    const daysLeft = liveUntil === null ? null : ((liveUntil - latest) * LEDGER_SECONDS) / 86_400;
    rows.push({ what, liveUntil, daysLeft, ok: daysLeft !== null && daysLeft >= minDays });
    return hit?.val;
  });
}

/** The wasm hash an instance runs: its own, or the one its executable reference names. */
async function executableOf(label: string, instance: any): Promise<string | null> {
  const exe = instance?.contractData?.val?.instance?.executable ?? instance?.data?.val?.instance?.executable;
  if (!exe) return null;
  if (exe.wasmHash) {
    await check([{ what: `${label} code`, key: codeKey(exe.wasmHash) }]);
    return exe.wasmHash;
  }
  return null; // an external reference: checked with the factory that owns it
}

// A factory: instance, code, the "wall" reference and the wasm it names, the registry.
async function checkFactory(label: string, id: string) {
  const [instance] = await check([{ what: `${label} instance`, key: instanceKey(id) }]);
  await executableOf(label, instance);
  const [reference] = await check([{ what: `${label} "wall" reference`, key: dataKey(id, xdr.ScVal.scvExecutableTag("wall")) }]);
  const f = await clientFor(WASM.factory, id);
  const hash = Buffer.from((await f.wall_hash()).result as Uint8Array).toString("hex");
  await check([{ what: `${label} wall code ${hash.slice(0, 8)}… (the reference's wasm)`, key: codeKey(hash) }]);
  const count = Number((await f.wall_count()).result);
  await check(Array.from({ length: count }, (_, i) => ({ what: `${label} registry entry ${i + 1}`, key: dataKey(id, enumKey("Wall", xdr.ScVal.scvU32(i + 1))) })));
  return reference;
}
const ref = await checkFactory("factory", cfg.factoryId);

// Demo token: instance and code.
const [tokenInstance] = await check([{ what: "demo token instance", key: instanceKey(cfg.demoTokenId) }]);
await executableOf("demo token", tokenInstance);

// Walls: instance, posters, fundings, token balance.
const walls = [...new Set([...cfg.showcaseWalls, ...(cfg.usdcWall ? [cfg.usdcWall] : []), ...extraWalls])];
for (const id of walls) {
  const label = `wall ${id.slice(0, 4)}…${id.slice(-4)}`;
  await check([{ what: `${label} instance`, key: instanceKey(id) }]);
  const wall = await clientFor(WASM.wall, id);
  const c = (await wall.config()).result as { poster_count: number; funding_count: number; token: string };
  await check([
    ...Array.from({ length: c.poster_count }, (_, i) => ({ what: `${label} poster ${i + 1}`, key: dataKey(id, enumKey("Poster", xdr.ScVal.scvU32(i + 1))) })),
    ...Array.from({ length: c.funding_count }, (_, i) => ({ what: `${label} funding ${i + 1}`, key: dataKey(id, enumKey("Funding", xdr.ScVal.scvU32(i + 1))) })),
  ]);
  if (c.token === cfg.demoTokenId) await check([{ what: `${label} demo-token balance`, key: dataKey(c.token, enumKey("Balance", new Address(id).toScVal())) }]);
  if (c.token === cfg.usdcTokenId) await check([{ what: `${label} USDC balance (on the USDC contract)`, key: dataKey(c.token, enumKey("Balance", new Address(id).toScVal())) }]);
}

// The fleet upgrade proof: its own factory and the two walls the proof page reads.
const FLEET = `${ROOT}/app/src/config/fleet-proof.json`;
if (existsSync(FLEET)) {
  const fleet = JSON.parse(readFileSync(FLEET, "utf8")) as { factory: { id: string }; walls: { id: string }[] };
  await checkFactory("fleet-proof factory", fleet.factory.id);
  for (const w of fleet.walls) await check([{ what: `fleet-proof wall ${w.id.slice(0, 4)}…${w.id.slice(-4)} instance`, key: instanceKey(w.id) }]);
}

const width = Math.max(...rows.map((r) => r.what.length));
console.log(`Latest ledger ${latest}; pass = live for at least ${minDays} more days (≈${LEDGER_SECONDS} s a ledger)\n`);
for (const r of rows) {
  const left = r.daysLeft === null ? "missing" : `${r.daysLeft.toFixed(1)} days (until ledger ${r.liveUntil})`;
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.what.padEnd(width)}  ${left}`);
}
const failed = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length - failed} of ${rows.length} entries pass${ref ? "" : '; the "wall" reference was not found'}`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ at: new Date().toISOString(), latest, minDays, rows }, null, 2));
process.exit(failed ? 1 : 0);
