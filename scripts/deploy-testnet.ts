// Deploys Tuppence to Stellar testnet and seeds the showcase wall. Rerunnable:
// whatever is already live and complete is kept, the rest is (re)built, so the
// same command recovers from a testnet reset.
//
//   1. keys: DEPLOYER_SECRET, SHOWCASE_VENDOR_SECRET and SHOWCASE_DONOR_SECRET from
//      the git-ignored .env, generated and funded by Friendbot when missing;
//   2. uploads the wall, factory and demo token Wasm (skipped when on the ledger);
//   3. the demo token and a factory whose "wall" executable reference is wall v1
//      (kept when the configured ones are still live);
//   4. the showcase wall, created through the factory: 12 fundings fill its 64
//      slots, then the vendor redeems 32 of them (a half-done seed resumes);
//   5. writes app/src/config/testnet.json, app/src/config/showcase.json (every
//      seeded hash) and docs/proof.md. All of it is public; no secret is written.
//
// Usage: npm run deploy:testnet [-- --redeploy] [-- --reseed]
//        node scripts/deploy-testnet.ts --env <file> --out <dir>   (a run from fresh
//        keys that writes its config and proof to <dir> instead of the repo)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { keyFromEnv, loadEnv, ROOT, useEnvFile } from "./lib/env.ts";
import { clientFor, deploy, explorerContract, explorerTx, fund, recentTx, retry, send, server, uploadWasm, WASM } from "./lib/chain.ts";
import { SHOWCASE } from "./lib/showcase-seed.ts";

const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const redeploy = args.includes("--redeploy");
const reseed = args.includes("--reseed") || redeploy;
if (opt("--env")) useEnvFile(resolve(opt("--env")!));
const out = opt("--out") ? resolve(opt("--out")!) : null;
const CONFIG_IN = join(ROOT, "app/src/config/testnet.json");
const CONFIG_OUT = out ? join(out, "testnet.json") : CONFIG_IN;
const SEED_OUT = out ? join(out, "showcase.json") : join(ROOT, "app/src/config/showcase.json");
const PROOF_OUT = out ? join(out, "proof.md") : join(ROOT, "docs/proof.md");
const UNITS = 10_000_000n;
const log = (...a: unknown[]) => console.error("·", ...a);

interface SeedRecord {
  wall: string;
  name: string;
  vendor: string;
  donor: string;
  price: number;
  dailyCap: number;
  expirySecs: number;
  createdTx: string;
  faucetTxs: string[];
  fundings: { id: number; name: string; note: string; meals: number; firstSlot: number; tx: string }[];
  redemptions: { slot: number; tx: string }[];
  seededAt?: string;
}

loadEnv();
const key = async (name: string) => {
  const { kp, created } = keyFromEnv(name);
  log(`${name.replace("_SECRET", "").toLowerCase()} ${kp.publicKey()}${created ? " (new key, saved to the env file)" : ""}: ${await fund(kp.publicKey())}`);
  return kp;
};
const admin = await key("DEPLOYER_SECRET");
const vendor = await key("SHOWCASE_VENDOR_SECRET");
const donor = await key("SHOWCASE_DONOR_SECRET");

// The repo's run keeps what is live; a run into --out starts from nothing, or resumes from what it wrote there.
const base = JSON.parse(readFileSync(CONFIG_IN, "utf8"));
const previous = existsSync(CONFIG_OUT) ? JSON.parse(readFileSync(CONFIG_OUT, "utf8")) : out ? {} : base;
const config = { ...base, ...previous };
const writeConfig = () => {
  mkdirSync(join(CONFIG_OUT, ".."), { recursive: true });
  writeFileSync(CONFIG_OUT, JSON.stringify(config, null, 2) + "\n");
};
const isLive = async (id?: string) => {
  if (!id) return false;
  const k = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));
  return (await server.getLedgerEntries(k)).entries.length > 0;
};

const wall = await uploadWasm(admin, WASM.wall);
const factoryWasm = await uploadWasm(admin, WASM.factory);
const tokenWasm = await uploadWasm(admin, WASM.token);
log(`wasm: wall ${wall.wasmHash.slice(0, 8)}, factory ${factoryWasm.wasmHash.slice(0, 8)}, token ${tokenWasm.wasmHash.slice(0, 8)}`);

let token: { id: string; tx: string };
if (!redeploy && (await isLive(previous.demoTokenId))) {
  token = { id: previous.demoTokenId, tx: previous.deployment?.tokenTx ?? "" };
  log(`demo token ${token.id} is live: kept`);
} else {
  token = await deploy(admin, tokenWasm.wasmHash, null);
  log(`demo token ${token.id} (tx ${token.tx})`);
}

let factory: { id: string; tx: string };
const factoryKept = !redeploy && (await isLive(previous.factoryId));
if (factoryKept) {
  factory = { id: previous.factoryId, tx: previous.deployment?.factoryTx ?? "" };
  log(`factory ${factory.id} is live: kept`);
} else {
  factory = await deploy(admin, factoryWasm.wasmHash, { admin: admin.publicKey(), wall_wasm_hash: Buffer.from(wall.wasmHash, "hex") });
  log(`factory ${factory.id} (tx ${factory.tx})`);
}

config.factoryId = factory.id;
config.demoTokenId = token.id;
config.deployment = { at: factoryKept && previous.deployment?.at ? previous.deployment.at : new Date().toISOString(), admin: admin.publicKey(), factoryTx: factory.tx, tokenTx: token.tx, wallWasmHash: wall.wasmHash };
if (!factoryKept) config.showcaseWalls = [];
writeConfig();

// The showcase: kept when complete, resumed when half-seeded, else created.
const saved: SeedRecord | null = existsSync(SEED_OUT) ? JSON.parse(readFileSync(SEED_OUT, "utf8")) : null;
let seed: SeedRecord;
const save = () => {
  mkdirSync(join(SEED_OUT, ".."), { recursive: true });
  writeFileSync(SEED_OUT, JSON.stringify(seed, null, 2) + "\n");
};
const keep = !reseed && factoryKept && saved && saved.wall === previous.showcaseWalls?.[0] && saved.vendor === vendor.publicKey() && (await isLive(saved.wall));
if (keep) {
  seed = saved!;
  log(`showcase ${seed.wall} is live: checking its seed`);
} else {
  const f = await clientFor(WASM.factory, factory.id, vendor);
  const created = await retry("create the showcase", async () =>
    send(await f.create_wall({ vendor: vendor.publicKey(), token: token.id, name: SHOWCASE.name, meal_price: BigInt(SHOWCASE.price) * UNITS, daily_cap: SHOWCASE.dailyCap, expiry_secs: BigInt(SHOWCASE.expirySecs) })),
  );
  seed = { wall: created.result as string, name: SHOWCASE.name, vendor: vendor.publicKey(), donor: donor.publicKey(), price: SHOWCASE.price, dailyCap: SHOWCASE.dailyCap, expirySecs: SHOWCASE.expirySecs, createdTx: created.tx, faucetTxs: [], fundings: [], redemptions: [] };
  save();
  config.showcaseWalls = [seed.wall];
  writeConfig();
  log(`showcase ${seed.wall} created (tx ${created.tx})`);
}

const wallAsDonor = await clientFor(WASM.wall, seed.wall, donor);
const wallAsVendor = await clientFor(WASM.wall, seed.wall, vendor);
const tokenAsDonor = await clientFor(WASM.token, token.id, donor);
// Every step re-reads the chain first, so a retry never repeats a step that already landed.
const fundings = async () => ((await retry("read the wall", async () => (await wallAsDonor.config()).result)) as { funding_count: number }).funding_count;
const balance = async () => (await retry("read a balance", async () => (await tokenAsDonor.balance({ id: donor.publicKey() })).result)) as bigint;
const redeemedMap = async () => ((await retry("read the poster", async () => (await wallAsVendor.poster_view({ poster: 1 })).result)) as { poster: { redeemed: bigint } }).poster.redeemed;

// Demo dollars for the fundings still to come (the faucet gives 100 at a time).
const owed = SHOWCASE.fundings.slice(await fundings()).reduce((n, x) => n + BigInt(x.meals * SHOWCASE.price) * UNITS, 0n);
for (let held = await balance(); held < owed; ) {
  const before = held;
  const { tx } = await retry("faucet", async () => ((await balance()) > before ? { tx: "" } : send(await tokenAsDonor.faucet({ to: donor.publicKey() }))));
  held = await balance();
  if (tx) seed.faucetTxs.push(tx);
  save();
  log(`faucet: donor holds ${held / UNITS} demo dollars${tx ? ` (tx ${tx})` : ""}`);
}

for (let count = await fundings(); count < SHOWCASE.fundings.length; count = await fundings()) {
  const plan = SHOWCASE.fundings[count];
  const id = count + 1;
  const firstSlot = SHOWCASE.fundings.slice(0, count).reduce((n, x) => n + x.meals, 0) + 1;
  let { tx } = await retry(`funding ${id}`, async () =>
    (await fundings()) > count ? { tx: "" } : send(await wallAsDonor.fund({ donor: donor.publicKey(), meals: plan.meals, name: plan.name, note: plan.note })),
  );
  tx ||= await recentTx(seed.wall, [xdr.ScVal.scvSymbol("funded"), xdr.ScVal.scvU32(id)]);
  seed.fundings = seed.fundings.filter((f) => f.id !== id).concat({ id, ...plan, firstSlot, tx });
  save();
  log(`funding ${id}: ${plan.meals} meals, slots ${firstSlot}–${firstSlot + plan.meals - 1}${plan.name ? `, ${plan.name}` : ""} (tx ${tx})`);
}

const isRedeemed = (map: bigint, slot: number) => ((map >> BigInt(slot - 1)) & 1n) === 1n;
for (const slot of SHOWCASE.redeem) {
  if (isRedeemed(await redeemedMap(), slot) && seed.redemptions.some((r) => r.slot === slot && r.tx)) continue;
  let { tx } = await retry(`redeem slot ${slot}`, async () =>
    isRedeemed(await redeemedMap(), slot) ? { tx: "" } : send(await wallAsVendor.redeem({ by: vendor.publicKey(), poster: 1, slot: slot - 1 })),
  );
  tx ||= await recentTx(seed.wall, [xdr.ScVal.scvSymbol("redeemed"), xdr.ScVal.scvU32(1), xdr.ScVal.scvU32(slot - 1)]);
  seed.redemptions = seed.redemptions.filter((r) => r.slot !== slot).concat({ slot, tx });
  save();
  log(`redeemed slot ${slot} (tx ${tx})`);
}
seed.fundings.sort((a, b) => a.id - b.id);
seed.redemptions.sort((a, b) => a.slot - b.slot);
seed.seededAt ??= new Date().toISOString();
save();

// What the chain now says, checked before anything is published.
const check = (await wallAsVendor.poster_view({ poster: 1 })).result as { poster: { filled: number; redeemed: bigint } };
const redeemed = check.poster.redeemed.toString(2).split("").filter((b) => b === "1").length;
if (check.poster.filled !== 64 || redeemed !== 32) throw new Error(`showcase reads ${check.poster.filled} funded, ${redeemed} redeemed; expected 64 and 32`);
const missing = [...seed.fundings, ...seed.redemptions].filter((x) => !x.tx).length;
if (seed.fundings.length !== 12 || seed.redemptions.length !== 32 || missing) throw new Error(`the seed record lacks ${missing} hashes; run again to fill them in`);
log(`showcase holds 64 funded, 32 redeemed; the record has every hash`);

config.showcaseWalls = [seed.wall];
writeConfig();
mkdirSync(join(PROOF_OUT, ".."), { recursive: true });
writeFileSync(PROOF_OUT, proof());
log(`wrote ${CONFIG_OUT.replace(ROOT, "")}, ${SEED_OUT.replace(ROOT, "")}, ${PROOF_OUT.replace(ROOT, "")}`);
console.log(JSON.stringify({ factory: factory.id, token: token.id, showcase: seed.wall, fundings: seed.fundings.length, redemptions: seed.redemptions.length }, null, 2));

function proof(): string {
  const link = (h: string) => (h ? `[${h.slice(0, 8)}…${h.slice(-4)}](${explorerTx(h)})` : "(kept from an earlier run)");
  const c = (id: string) => `[\`${id}\`](${explorerContract(id)})`;
  const rows = seed.fundings.map((f) => `| ${f.id} | ${f.firstSlot}–${f.firstSlot + f.meals - 1} | ${f.name || "anonymous"} | ${f.note ? `“${f.note}”` : ""} | ${link(f.tx)} |`);
  const reds = seed.redemptions.map((r) => `| ${r.slot} | ${link(r.tx)} |`);
  return `# On-chain proof (Stellar testnet)

Generated by \`npm run deploy:testnet\` on ${new Date().toISOString().slice(0, 10)}. Every link opens stellar.expert. All of it is testnet: demo dollars have no value.

## Contracts

| What | ID | Created by |
|---|---|---|
| Wall factory | ${c(factory.id)} | ${link(factory.tx)} |
| Demo dollar token (SEP-41 with a faucet) | ${c(token.id)} | ${link(token.tx)} |
| Showcase wall, "${seed.name}" | ${c(seed.wall)} | ${link(seed.createdTx)} |

The factory deploys every wall from its "wall" executable reference, which names the wall Wasm \`${wall.wasmHash}\`. Deployer: \`${admin.publicKey()}\`.

## The showcase wall

Seeded by the Tuppence team with real testnet transactions: ${SHOWCASE.price} demo dollars a meal, a daily cap of ${seed.dailyCap}. The vendor is \`${seed.vendor}\`; the seeded donor is \`${seed.donor}\` (the names and notes are part of the seed). Twelve fundings fill all 64 slots of poster 1; the vendor redeemed 32 of them. Slot 2, Ana's tab on the landing page, is still waiting.

### Fundings

| Funding | Slots | Name | Note | Transaction |
|---|---|---|---|---|
${rows.join("\n")}

### Redemptions (32 of 64)

| Slot | Transaction |
|---|---|
${reds.join("\n")}
${seed.faucetTxs.length ? `\nDemo dollars for the seed came from the token's faucet: ${seed.faucetTxs.map(link).join(", ")}.\n` : ""}`;
}
