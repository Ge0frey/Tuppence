import { useEffect, useState } from "react";
import { Link } from "../components/Link";
import { Progress } from "../components/Progress";
import { TopBar } from "../components/TopBar";
import { read, wallAt } from "../lib/chain";
import { readPairing, saveScanner } from "../lib/keys";

type PairPage =
  | { state: "checking" }
  | { state: "paired"; wall: string; name: string }
  | { state: "revoked"; name: string }
  | { state: "invalid" }
  | { state: "error" };

/** The pairing link a vendor's console shows once: keeps the scanner key on this phone. */
export function Pair({ hash }: { hash: string }) {
  const [page, setPage] = useState<PairPage>({ state: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const pairing = readPairing(hash);
    if (!pairing) return setPage({ state: "invalid" });
    let live = true;
    (async () => {
      try {
        const cfg = await read(wallAt(pairing.wall).config(), "wall");
        if (!live) return;
        if (!cfg.scanners.includes(pairing.kp.publicKey())) return setPage({ state: "revoked", name: cfg.name });
        saveScanner(pairing.wall, pairing.kp);
        // The key stays on this phone only: take it out of the address bar and history.
        history.replaceState(null, "", "/pair");
        setPage({ state: "paired", wall: pairing.wall, name: cfg.name });
      } catch {
        if (live) setPage({ state: "error" });
      }
    })();
    return () => {
      live = false;
    };
  }, [hash, attempt]);

  return (
    <div className="app">
      <TopBar phone note="Scanner pairing" />
      <main id="main" className="phone-page phone-body">
        {page.state === "checking" && <div className="wallet-box"><Progress label="Pairing" /><p className="msg-strong">Pairing this phone…</p></div>}
        {page.state === "paired" && (
          <div className="wallet-box wallet-box--done">
            <p className="msg-big">This phone is a scanner for {page.name}</p>
            <p>It redeems tabs up to the wall’s daily cap. Payouts always go to the vendor.</p>
            <Link className="btn btn--primary btn--big" href={`/v/${page.wall}/scan`}>Open the scanner</Link>
          </div>
        )}
        {page.state === "revoked" && (
          <div className="wallet-box wallet-box--err" role="alert">
            <p className="msg-strong msg-danger">This pairing QR for {page.name} was revoked.</p>
            <p>Ask the vendor to pair this phone again.</p>
          </div>
        )}
        {page.state === "invalid" && (
          <div className="wallet-box wallet-box--err" role="alert">
            <p className="msg-strong msg-danger">That pairing link is incomplete.</p>
            <p>Scan the QR on the vendor’s console again.</p>
            <Link className="link-verb" href="/">Home</Link>
          </div>
        )}
        {page.state === "error" && (
          <div className="wallet-box wallet-box--err" role="alert">
            <p className="msg-strong msg-danger">Can’t reach Stellar testnet.</p>
            <button type="button" className="btn btn--secondary" onClick={() => { setPage({ state: "checking" }); setAttempt((n) => n + 1); }}>Retry</button>
          </div>
        )}
      </main>
    </div>
  );
}
