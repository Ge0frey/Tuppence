// Script keys live in the git-ignored .env at the repo root. A missing key is
// generated, funded by Friendbot and appended there. Secrets are never printed.
import { appendFileSync, chmodSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let ENV_PATH = fileURLToPath(new URL("../../.env", import.meta.url));

/** Uses another env file for keys (for a run from fresh keys). */
export function useEnvFile(path: string): void {
  ENV_PATH = path;
}

export function loadEnv(): void {
  if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);
}

export function keyFromEnv(name: string): { kp: Keypair; created: boolean } {
  const existing = process.env[name]?.trim();
  if (existing) return { kp: Keypair.fromSecret(existing), created: false };
  const kp = Keypair.random();
  const needsNewline = existsSync(ENV_PATH) && !readFileSync(ENV_PATH, "utf8").endsWith("\n") && readFileSync(ENV_PATH, "utf8").length > 0;
  appendFileSync(ENV_PATH, `${needsNewline ? "\n" : ""}${name}=${kp.secret()}\n`, { mode: 0o600 });
  chmodSync(ENV_PATH, 0o600);
  process.env[name] = kp.secret();
  return { kp, created: true };
}
