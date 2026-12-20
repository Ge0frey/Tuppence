// F14 Connect your own wallet, through Stellar Wallets Kit. The kit is loaded only
// when someone chooses their own wallet, so the demo path never downloads it.
import { config } from "../config";
import { WalletRefused, type WalletSigner } from "./signer";
import type { Role } from "./keys";

type Saved = { address: string; id: string; name: string };
const storageKey = (role: Role) => `tuppence.${role}.wallet`;

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;
let kitReady: Promise<Kit> | null = null;

// The design system's tokens, read by the kit's wallet picker from this page's styles.
const theme = {
  background: "var(--color-surface)",
  "background-secondary": "var(--color-surface-2)",
  "foreground-strong": "var(--color-text)",
  foreground: "var(--color-text)",
  "foreground-secondary": "var(--color-text-muted)",
  primary: "var(--color-accent)",
  "primary-foreground": "var(--color-on-accent)",
  transparent: "transparent",
  lighter: "var(--color-bg)",
  light: "var(--color-surface-2)",
  "light-gray": "var(--color-disabled)",
  gray: "var(--color-slot-line)",
  danger: "var(--color-danger)",
  border: "var(--color-border)",
  shadow: "var(--shadow-none)",
  "border-radius": "var(--radius-panel)",
  "font-family": "var(--font-text)",
};

function kit(): Promise<Kit> {
  kitReady ??= Promise.all([import("@creit.tech/stellar-wallets-kit/sdk"), import("@creit.tech/stellar-wallets-kit/modules/utils")]).then(
    ([{ StellarWalletsKit }, { defaultModules }]) => {
      StellarWalletsKit.init({
        modules: defaultModules(),
        network: config.networkPassphrase as never,
        theme,
        authModal: { showInstallLabel: true, hideUnsupportedWallets: false },
      });
      return StellarWalletsKit;
    },
  );
  return kitReady.catch((e) => {
    kitReady = null;
    throw e;
  });
}

/** The kit rejects with plain { code, message } objects; -4 is the person declining. */
function refused(e: unknown, doing: string): WalletRefused {
  const { code, message } = (e ?? {}) as { code?: number; message?: string };
  if (code === -4 || /reject|declin|denied|cancel/i.test(message ?? "")) return new WalletRefused(`You declined in your wallet. Nothing was ${doing}.`);
  if (/closed the modal|modal closed/i.test(message ?? "")) return new WalletRefused("closed");
  return new WalletRefused(`Your wallet couldn’t finish: ${message || "no reason given"}.`);
}

function signer(saved: Saved): WalletSigner {
  const opts = { networkPassphrase: config.networkPassphrase, address: saved.address };
  const ready = async () => {
    const k = await kit();
    k.setWallet(saved.id);
    return k;
  };
  return {
    kind: "wallet",
    name: saved.name,
    publicKey: () => saved.address,
    async signTransaction(xdr) {
      const k = await ready();
      try {
        return await k.signTransaction(xdr, opts);
      } catch (e) {
        throw refused(e, "sent");
      }
    },
    async signAuthEntry(entry) {
      const k = await ready();
      try {
        return await k.signAuthEntry(entry, opts);
      } catch (e) {
        throw refused(e, "sent");
      }
    },
  };
}

export function loadOwnWallet(role: Role): WalletSigner | null {
  try {
    const raw = localStorage.getItem(storageKey(role));
    const saved = raw ? (JSON.parse(raw) as Saved) : null;
    return saved?.address && saved.id ? signer(saved) : null;
  } catch {
    return null;
  }
}

export function forgetOwnWallet(role: Role): void {
  localStorage.removeItem(storageKey(role));
}

/**
 * Opens the kit's wallet picker and keeps the chosen account for this role. Resolves
 * null if the person closes the picker. A wallet set to another network is refused,
 * because every transaction here is for Stellar testnet.
 */
export async function connectOwnWallet(role: Role): Promise<WalletSigner | null> {
  const [k, { closeEvent }] = await Promise.all([kit(), import("@creit.tech/stellar-wallets-kit/state")]);
  // The kit's picker closes on its × or a click outside; Escape closes it too.
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeEvent.next();
  document.addEventListener("keydown", onKey);
  let address: string;
  try {
    ({ address } = await k.authModal());
  } catch (e) {
    const r = refused(e, "connected");
    if (r.message === "closed") return null;
    throw r;
  } finally {
    document.removeEventListener("keydown", onKey);
  }
  let passphrase: string | null = null;
  try {
    passphrase = (await k.getNetwork()).networkPassphrase;
  } catch {
    // Some wallets can't report their network; they still sign for the network we name.
  }
  if (passphrase && passphrase !== config.networkPassphrase) {
    throw new WalletRefused("Your wallet is set to another network. Switch it to Testnet, then connect again.");
  }
  const saved: Saved = { address, id: k.selectedModule.productId, name: k.selectedModule.productName };
  localStorage.setItem(storageKey(role), JSON.stringify(saved));
  return signer(saved);
}
