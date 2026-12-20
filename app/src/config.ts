// App configuration. Public contract IDs live in config/testnet.json, which the
// deploy-and-seed script writes and the repo commits; each VITE_* variable, when
// set, overrides its value. Nothing secret is ever read here.
import testnet from "./config/testnet.json";

const env = import.meta.env;

function pick(name: string, fallback: string): string {
  const v = env[name];
  return typeof v === "string" && v.trim() !== "" ? v.trim() : fallback;
}

function list(name: string, fallback: string[]): string[] {
  const v = env[name];
  return typeof v === "string" && v.trim() !== "" ? v.split(",").map((s) => s.trim()).filter(Boolean) : fallback;
}

export const config = {
  rpcUrl: pick("VITE_RPC_URL", testnet.rpcUrl),
  networkPassphrase: pick("VITE_NETWORK_PASSPHRASE", testnet.networkPassphrase),
  friendbotUrl: testnet.friendbotUrl,
  explorerUrl: pick("VITE_EXPLORER_URL", testnet.explorerUrl).replace(/\/+$/, ""),
  /** Base URL printed into tab QR codes; the current origin when unset. */
  publicBaseUrl: pick("VITE_PUBLIC_BASE_URL", testnet.publicBaseUrl || (typeof location !== "undefined" ? location.origin : "")),
  factoryId: pick("VITE_FACTORY_ID", testnet.factoryId),
  demoTokenId: pick("VITE_DEMO_TOKEN_ID", testnet.demoTokenId),
  showcaseWalls: list("VITE_SHOWCASE_WALLS", testnet.showcaseWalls as string[]),
  usdcWall: testnet.usdcWall,
  /** Circle's testnet USDC (its Stellar Asset Contract), the USDC wall's token. */
  usdcTokenId: testnet.usdcTokenId ?? "",
  /** Who deployed the factory and token, their transactions, and the wall wasm the factory started with. */
  deployment: testnet.deployment,
  /** The public source repository, for the proof page's links to tests and scripts; repo paths when unset. */
  sourceUrl: pick("VITE_SOURCE_URL", "").replace(/\/+$/, ""),
} as const;

export type AppConfig = typeof config;
