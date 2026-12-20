// F13 USDC wall, on testnet: a showcase wall paid in Circle's testnet USDC.
//   1. a vendor and a donor key (saved to the env file), each with a USDC trustline;
//   2. the donor buys 10 testnet USDC with testnet XLM on the testnet DEX when it
//      holds too little (or paste its address into Circle's faucet and run again);
//   3. the factory creates the wall in USDC; the donor funds 5 meals at 1 USDC;
//      the vendor redeems 2, each paid out in USDC;
//   4. writes usdcWall and usdcTokenId into app/src/config/testnet.json, the record
//      into app/src/config/usdc-wall.json, and docs/usdc-wall.md.
// Every step re-reads the chain first, so a rerun resumes where it stopped.
// Usage: npm run usdc-wall
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Address, Asset, Keypair, Operation, xdr } from "@stellar/stellar-sdk";
import { keyFromEnv, loadEnv, ROOT } from "./lib/env.ts";
import { clientFor, explorerContract, explorerTx, extendEntry, fund, recentTx, retry, send, server, submitClassic, WASM } from "./lib/chain.ts";

/** Circle's testnet USDC: the classic asset and its Stellar Asset Contract. */
export const USDC = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  sac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};
const UNITS = 10_000_000n; // USDC has 7 decimals on Stellar
const PLAN = {
  name: "Harbour Lane Canteen (USDC)",
  price: 1,
  dailyCap: 40,
  expirySecs: 60 * 86_400,
  fundings: [
    { meals: 3, name: "Mei", note: "Paid in USDC." },
    { meals: 2, name: "", note: "" },
  ],
  redeem: [1, 4],
};
const owed = BigInt(PLAN.fundings.reduce((n, f) => n + f.meals, 0) * PLAN.price) * UNITS;

const log = (...a: unknown[]) => console.error("·", ...a);
const CONFIG = join(ROOT, "app/src/config/testnet.json");
const RECORD = join(ROOT, "app/src/config/usdc-wall.json");
const DOC = join(ROOT, "docs/usdc-wall.md");

interface UsdcRecord {
  wall: string;
  name: string;
  vendor: string;
  donor: string;
  createdTx: string;
  trustTxs: string[];
  buyTxs: string[];
  fundings: { id: number; meals: number; name: string; note: string; firstSlot: number; tx: string }[];
  redemptions: { slot: number; tx: string }[];
}

loadEnv();
const config = JSON.parse(readFileSync(CONFIG, "utf8"));
const vendor = keyFromEnv("USDC_VENDOR_SECRET").kp;
const donor = keyFromEnv("USDC_DONOR_SECRET").kp;
for (const [role, kp] of [["vendor", vendor], ["donor", donor]] as const) log(`usdc ${role} ${kp.publicKey()}: ${await fund(kp.publicKey())}`);

const saved: UsdcRecord | null = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : null;
const rec: UsdcRecord = saved && saved.vendor === vendor.publicKey() && saved.donor === donor.publicKey()
  ? saved
  : { wall: "", name: PLAN.name, vendor: vendor.publicKey(), donor: donor.publicKey(), createdTx: "", trustTxs: [], buyTxs: [], fundings: [], redemptions: [] };
const save = () => writeFileSync(RECORD, JSON.stringify(rec, null, 2) + "\n");

// 1. Trustlines: a classic asset reaches an account only through one.
const usdc = new Asset(USDC.code, USDC.issuer);
async function hasTrust(pub: string) {
  const key = xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId: Keypair.fromPublicKey(pub).xdrAccountId(), asset: usdc.toTrustLineXDRObject() }));
  return (await server.getLedgerEntries(key)).entries.length > 0;
}
for (const kp of [vendor, donor]) {
  if (await retry("read a trustline", () => hasTrust(kp.publicKey()))) continue;
  const tx = await retry("add a trustline", async () => ((await hasTrust(kp.publicKey())) ? "" : submitClassic(kp, [Operation.changeTrust({ asset: usdc })])));
  if (tx) rec.trustTxs.push(tx);
  save();
  log(`USDC trustline for ${kp.publicKey().slice(0, 6)}… (tx ${tx})`);
}

// 2. The donor's USDC for the fundings still to come.
const tokenAsDonor = await clientFor(WASM.token, USDC.sac, donor);
const usdcHeld = async () => (await retry("read a USDC balance", async () => (await tokenAsDonor.balance({ id: donor.publicKey() })).result)) as bigint;

// 3. The wall: kept when it is live and in USDC, else created through the factory.
async function isLive(id: string) {
  if (!id) return false;
  try {
    const c = await clientFor(WASM.wall, id);
    return ((await c.config()).result as { token: string }).token === USDC.sac;
  } catch {
    return false;
  }
}
if (!(await isLive(rec.wall))) {
  Object.assign(rec, { wall: "", createdTx: "", fundings: [], redemptions: [] });
  const f = await clientFor(WASM.factory, config.factoryId, vendor);
  const created = await retry("create the USDC wall", async () =>
    send(await f.create_wall({ vendor: vendor.publicKey(), token: USDC.sac, name: PLAN.name, meal_price: BigInt(PLAN.price) * UNITS, daily_cap: PLAN.dailyCap, expiry_secs: BigInt(PLAN.expirySecs) })),
  );
  rec.wall = String(created.result);
  rec.createdTx = created.tx;
  save();
  log(`USDC wall ${rec.wall} created (tx ${created.tx})`);
}
const wallAsDonor = await clientFor(WASM.wall, rec.wall, donor);
const wallAsVendor = await clientFor(WASM.wall, rec.wall, vendor);
const fundings = async () => ((await retry("read the wall", async () => (await wallAsDonor.config()).result)) as { funding_count: number }).funding_count;
const redeemedMap = async () => ((await retry("read the poster", async () => (await wallAsVendor.poster_view({ poster: 1 })).result)) as { poster: { redeemed: bigint } }).poster.redeemed;

const stillOwed = BigInt(PLAN.fundings.slice(await fundings()).reduce((n, f) => n + f.meals * PLAN.price, 0)) * UNITS;
if ((await usdcHeld()) < stillOwed) {
  // Circle's testnet USDC trades for testnet XLM on the testnet DEX; buy 10 for at most 500 XLM.
  try {
    const before = await usdcHeld();
    const tx = await retry("buy testnet USDC", async () =>
      (await usdcHeld()) > before
        ? ""
        : submitClassic(donor, [Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: "500", destination: donor.publicKey(), destAsset: usdc, destAmount: "10", path: [] })]),
    );
    if (tx) rec.buyTxs.push(tx);
    save();
    log(`donor holds ${Number(await usdcHeld()) / 1e7} testnet USDC${tx ? ` (bought, tx ${tx})` : ""}`);
  } catch (e) {
    log(`no USDC on the testnet DEX (${(e as Error).message.slice(0, 80)})`);
  }
}
if ((await usdcHeld()) < stillOwed) {
  console.error(`\nThe donor needs ${Number(stillOwed) / 1e7} testnet USDC. Paste ${donor.publicKey()} into Circle's faucet (https://faucet.circle.com, Stellar testnet), then run npm run usdc-wall again.`);
  process.exit(2);
}

for (let count = await fundings(); count < PLAN.fundings.length; count = await fundings()) {
  const plan = PLAN.fundings[count];
  const id = count + 1;
  const firstSlot = PLAN.fundings.slice(0, count).reduce((n, x) => n + x.meals, 0) + 1;
  let { tx } = await retry(`funding ${id}`, async () =>
    (await fundings()) > count ? { tx: "" } : send(await wallAsDonor.fund({ donor: donor.publicKey(), meals: plan.meals, name: plan.name, note: plan.note })),
  );
  tx ||= await recentTx(rec.wall, [xdr.ScVal.scvSymbol("funded"), xdr.ScVal.scvU32(id)]);
  rec.fundings = rec.fundings.filter((f) => f.id !== id).concat({ id, ...plan, firstSlot, tx });
  save();
  log(`funding ${id}: ${plan.meals} meals in USDC, slots ${firstSlot}–${firstSlot + plan.meals - 1} (tx ${tx})`);
}

const isRedeemed = (map: bigint, slot: number) => ((map >> BigInt(slot - 1)) & 1n) === 1n;
for (const slot of PLAN.redeem) {
  if (isRedeemed(await redeemedMap(), slot) && rec.redemptions.some((r) => r.slot === slot && r.tx)) continue;
  let { tx } = await retry(`redeem slot ${slot}`, async () =>
    isRedeemed(await redeemedMap(), slot) ? { tx: "" } : send(await wallAsVendor.redeem({ by: vendor.publicKey(), poster: 1, slot: slot - 1 })),
  );
  tx ||= await recentTx(rec.wall, [xdr.ScVal.scvSymbol("redeemed"), xdr.ScVal.scvU32(1), xdr.ScVal.scvU32(slot - 1)]);
  rec.redemptions = rec.redemptions.filter((r) => r.slot !== slot).concat({ slot, tx });
  save();
  log(`redeemed slot ${slot}: 1 USDC to the vendor (tx ${tx})`);
}
rec.fundings.sort((a, b) => a.id - b.id);
rec.redemptions.sort((a, b) => a.slot - b.slot);
save();
if ([...rec.fundings, ...rec.redemptions].some((x) => !x.tx)) throw new Error("the record lacks a hash; run again to fill it in");

// The USDC contract keeps balances for 30 days; keep the wall's for the longest TTL (anyone may extend an entry).
const balanceKey = xdr.LedgerKey.contractData(
  new xdr.LedgerKeyContractData({
    contract: new Address(USDC.sac).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Balance"), new Address(rec.wall).toScVal()]),
    durability: xdr.ContractDataDurability.persistent,
  }),
);
const extended = await retry("extend the wall's USDC balance", () => extendEntry(donor, balanceKey));
if (extended) log(`extended the wall's USDC balance entry (tx ${extended})`);

// 4. Config and the proof page.
config.usdcWall = rec.wall;
config.usdcTokenId = USDC.sac;
writeFileSync(CONFIG, JSON.stringify(config, null, 2) + "\n");
const vendorUsdc = (await (await clientFor(WASM.token, USDC.sac)).balance({ id: vendor.publicKey() })).result as bigint;
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;
const md = [
  "# USDC wall (Stellar testnet)",
  "",
  `Generated by \`npm run usdc-wall\` on ${new Date().toISOString().slice(0, 10)}. The same wall contract, created by the same factory, paid in Circle's testnet USDC (issuer \`${USDC.issuer}\`, Stellar Asset Contract [\`${USDC.sac}\`](${explorerContract(USDC.sac)})) instead of demo dollars. Testnet USDC has no value. The donor's USDC was bought for testnet XLM on the testnet DEX.`,
  "",
  `Wall: [\`${rec.wall}\`](${explorerContract(rec.wall)}), "${rec.name}", 1 USDC a meal, created in [${short(rec.createdTx)}](${explorerTx(rec.createdTx)}). Vendor \`${rec.vendor}\` (holds ${Number(vendorUsdc) / 1e7} USDC from redemptions); donor \`${rec.donor}\`.`,
  "",
  "| Step | Slots | Transaction |",
  "|---|---|---|",
  ...rec.fundings.map((f) => `| Funding ${f.id}${f.name ? `, ${f.name}` : ""}${f.note ? ` “${f.note}”` : ""}: ${f.meals} USDC to the wall | ${f.firstSlot}–${f.firstSlot + f.meals - 1} | [${short(f.tx)}](${explorerTx(f.tx)}) |`),
  ...rec.redemptions.map((r) => `| Redemption: 1 USDC to the vendor | ${r.slot} | [${short(r.tx)}](${explorerTx(r.tx)}) |`),
  "",
].join("\n");
writeFileSync(DOC, md);
log(`wrote ${CONFIG}, ${RECORD}, ${DOC}`);
console.log(JSON.stringify({ wall: rec.wall, fundings: rec.fundings.length, redemptions: rec.redemptions.length, vendorUsdc: Number(vendorUsdc) / 1e7 }, null, 2));
