// Regenerates the app's typed contract clients from the built Wasm, with the
// JS SDK's generator, into app/src/contracts/<contract>/. Run after
// `npm run contracts:build` whenever a contract's interface changes.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./lib/env.ts";

const generator = join(ROOT, "node_modules/@stellar/stellar-sdk/bin/stellar-js");
const tmp = mkdtempSync(join(tmpdir(), "tuppence-clients-"));
try {
  for (const name of ["wall", "wall_factory", "demo_token"]) {
    const wasm = join(ROOT, `contracts/target/wasm32v1-none/release/${name}.wasm`);
    execFileSync(process.execPath, [generator, "generate", "--wasm", wasm, "--output-dir", join(tmp, name), "--contract-name", name, "--overwrite"], { stdio: "ignore" });
    const dest = join(ROOT, "app/src/contracts", name);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    cpSync(join(tmp, name, "src"), dest, { recursive: true });
    // The generator imports Address in types.ts even when no type uses it.
    for (const file of readdirSync(dest)) {
      const path = join(dest, file);
      const src = readFileSync(path, "utf8");
      const unused = /^import \{Address\} from '@stellar\/stellar-sdk';\n/m;
      if (unused.test(src) && !/\bAddress\b/.test(src.replace(unused, ""))) writeFileSync(path, src.replace(unused, ""));
    }
    console.log(`app/src/contracts/${name}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
