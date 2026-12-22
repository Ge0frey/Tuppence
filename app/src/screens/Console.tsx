import { useEffect, useMemo, useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import type { WallRead } from "../lib/useWall";
import { Link } from "../components/Link";
import { PendingTx } from "../components/PendingTx";
import { Progress } from "../components/Progress";
import { Qr } from "../components/Qr";
import { Sheet } from "../components/Sheet";
import { TopBar } from "../components/TopBar";
import { TxLink, TxRefLink } from "../components/TxLink";
import { config } from "../config";
import { createAccountFrom, sendTx, wallAt } from "../lib/chain";
import { shortId } from "../lib/explorer";
import { messageFor } from "../lib/errors";
import { redemptionTx, useTxRef } from "../lib/events";
import { communityMax, expiredCount, moveExpired, nextExpiry } from "../lib/pot";
import { pairingUrl, vendorSigner } from "../lib/keys";
import { connectOwnWallet, forgetOwnWallet } from "../lib/ownWallet";
import { isWallet, type Signer } from "../lib/signer";
import { lastRedemption } from "../lib/store";
import { fromUnits, unitOf } from "../lib/units";
import { readPoster, todayCount, utcDay } from "../lib/wall";
import { useWall, WallMissing } from "../lib/useWall";
import { navigate } from "../router";

export const donorLink = (wall: string) => `${config.publicBaseUrl.replace(/\/+$/, "")}/w/${wall}`;

/** SC3 Vendor console. */
export function Console({ wall }: { wall: string }) {
  const { data, error, failures, loading, refresh } = useWall(wall, { balance: true });
  const [slow, setSlow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [connected, setConnected] = useState(0);
  const [last] = useState(() => lastRedemption(wall));

  useEffect(() => {
    if (data) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 10_000);
    return () => clearTimeout(t);
  }, [data, wall]);

  const stats = useMemo(() => {
    if (!data) return null;
    const today = utcDay();
    let waiting = 0;
    let paid = 0n;
    const recent: { poster: number; slot: number }[] = [];
    for (const v of data.posters) {
      const p = readPoster(v);
      waiting += p.counts.waiting;
      paid += p.price * BigInt(p.counts.redeemed);
      for (const s of p.slots) if (s.status === "redeemed" && s.day === today) recent.push({ poster: p.id, slot: s.n });
    }
    const latest = data.posters[data.posters.length - 1];
    return { today: todayCount(data.cfg, today), waiting, paid, recent: recent.reverse(), mark: latest ? readPoster(latest).slots : [] };
  }, [data]);

  if (error instanceof WallMissing) {
    return (
      <div className="app">
        <TopBar phone note="Vendor" />
        <main id="main" className="phone-page phone-body" role="alert">
          <h1 className="phone-title">This wall doesn’t exist on testnet.</h1>
          <Link className="btn btn--primary" href="/">Home</Link>
        </main>
      </div>
    );
  }

  const cfg = data?.cfg;
  // Re-read after a wallet connects (connected counts connections).
  const vendorKey = cfg && connected >= 0 ? vendorSigner(cfg.vendor) : null;
  const isVendor = !!vendorKey;
  const empty = !!cfg && cfg.funding_count === 0;
  const link = donorLink(wall);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="app">
      <TopBar phone note="Vendor" />
      <main id="main" className={`phone-page phone-body console${loading && !data ? " console--loading" : ""}`}>
        <PendingTx onConfirmed={() => refresh()} />
        <div className="console-head">
          {stats && <Sheet slots={stats.mark} className="console-mark" who={false} />}
          <div>
            <h1 className="phone-title">{cfg?.name ?? "Your wall"}</h1>
            <p className="muted console-sub">testnet · {unitOf(cfg?.token)}</p>
          </div>
        </div>

        {last && (
          <div className="banner banner--ok" role="status">
            <p><strong>Redeemed: poster {last.poster}, slot {last.slot}.</strong> Paid {last.price} {unitOf(cfg?.token)}.</p>
            <TxLink hash={last.hash} />
          </div>
        )}
        {!data && (
          <div className="banner">
            <Progress label="Updating" />
            <p>Updating from the wall…{slow && <> <button type="button" className="btn btn--small btn--secondary" onClick={refresh}>Retry</button></>}</p>
          </div>
        )}
        {data && failures >= 3 && (
          <div className="banner" role="status"><p>Updates paused: can’t reach Stellar testnet. <button type="button" className="btn btn--small btn--secondary" onClick={refresh}>Retry</button></p></div>
        )}
        {cfg && !isVendor && (
          <div className="banner banner--err" role="alert">
            <p><strong>This browser doesn’t hold the vendor key for this wall.</strong> Only the vendor can redeem or print: the browser that created the wall, or the wallet it was started with. You can still watch it from the donor view.</p>
            <Link className="link-verb" href={`/w/${wall}`}>Open the donor view</Link>
            <ConnectVendor vendor={cfg.vendor} onConnected={() => setConnected((n) => n + 1)} />
          </div>
        )}
        {cfg && isVendor && empty && (
          <div className="console-empty">
            <p className="msg-big">No meals funded yet. Share your donor link</p>
            <div className="share">
              <Qr className="share-qr" text={link} label="QR code of the donor link" />
              <p className="mono share-link">{link}</p>
              <button type="button" className="btn btn--secondary" onClick={copy}>{copied ? "Copied" : "Copy donor link"}</button>
            </div>
          </div>
        )}

        {cfg && isVendor && stats && (
          <div className="console-main">
            <div className="today">
              <span className="today-fig"><span className="num">{stats.today}</span></span>
              <span className="today-of">of <span className="num">{cfg.daily_cap}</span> today</span>
            </div>
            <dl className="console-stats">
              <div><dt>Tabs waiting</dt><dd className="num">{stats.waiting}</dd></div>
              <div><dt>Paid to you</dt><dd><span className="num">{fromUnits(stats.paid)}</span> {unitOf(cfg.token)}</dd></div>
              <div><dt>Wall balance</dt><dd><span className="num">{fromUnits(data?.balance ?? 0n)}</span> {unitOf(cfg.token)}</dd></div>
            </dl>
            <div className="console-actions">
              <button type="button" className="btn btn--primary btn--big" onClick={() => navigate(`/v/${wall}/scan`)}>Scan a tab</button>
              <button type="button" className="btn btn--secondary btn--big" onClick={() => navigate(`/w/${wall}/poster/${cfg.poster_count}`)}>Print poster</button>
            </div>
            {!empty && (
              <section className="console-sec" aria-label="Donor link">
                <h2>Donor link</h2>
                <p className="mono share-link">{link}</p>
                <button type="button" className="btn btn--secondary btn--small" onClick={copy}>{copied ? "Copied" : "Copy donor link"}</button>
              </section>
            )}
            {data && vendorKey && <PotSection wall={wall} data={data} kp={vendorKey} onDone={refresh} />}
            {data && vendorKey && <ScannersSection wall={wall} scanners={data.cfg.scanners} kp={vendorKey} onDone={refresh} />}
            <p className="key-note">{isWallet(vendorKey) ? `Your wallet (${vendorKey.name}) is this wall’s vendor; it asks you to approve each action.` : "This browser holds your vendor key."}</p>
            <section className="console-sec" aria-label="Recent redemptions">
              <h2>Recent redemptions</h2>
              <ol className="recent">
                {stats.recent.length === 0 ? <li className="muted">None yet today.</li> : stats.recent.slice(0, 8).map((r) => (
                  <RecentItem key={`${r.poster}-${r.slot}`} wall={wall} poster={r.poster} slot={r.slot} />
                ))}
              </ol>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

/** One of today's redemptions, with its transaction. */
function RecentItem({ wall, poster, slot }: { wall: string; poster: number; slot: number }) {
  const ref = useTxRef(() => redemptionTx(wall, poster, slot, utcDay()), `${poster}/${slot}`);
  return (
    <li>
      <span>Poster {poster}, slot {slot}</span>
      <span>today <TxRefLink txRef={ref} wall={wall} /></span>
    </li>
  );
}

/** "in 4 min", "in 3 h", "in 59 days": when the next waiting tab expires. */
export function expiresIn(sec: number): string {
  if (sec < 60) return "in under a minute";
  if (sec < 3_600) return `in ${Math.max(1, Math.round(sec / 60))} min`;
  if (sec < 172_800) return `in ${Math.ceil(sec / 3_600)} h`;
  return `in ${Math.ceil(sec / 86_400)} days`;
}

type PotState =
  | { state: "idle" }
  | { state: "moving" | "issuing"; slow?: boolean }
  | { state: "moved"; count: number; hashes: string[] }
  | { state: "issued"; meals: number; hash: string }
  | { state: "error"; message: string };

/** F14: a wall started with someone's own wallet can be run from any browser that connects it. */
function ConnectVendor({ vendor, onConnected }: { vendor: string; onConnected: () => void }) {
  const [state, setState] = useState<{ s: "idle" | "waiting" } | { s: "error"; message: string }>({ s: "idle" });
  async function connect() {
    setState({ s: "waiting" });
    try {
      const own = await connectOwnWallet("vendor");
      if (!own) return setState({ s: "idle" });
      if (own.publicKey() !== vendor) {
        // Keep no wallet that isn't this wall's vendor: it would hide a demo key elsewhere.
        forgetOwnWallet("vendor");
        return setState({ s: "error", message: `That wallet (${shortId(own.publicKey())}) isn’t this wall’s vendor.` });
      }
      setState({ s: "idle" });
      onConnected();
    } catch (e) {
      setState({ s: "error", message: messageFor(e) });
    }
  }
  return (
    <>
      <p className="connect-vendor">
        {state.s === "waiting" ? (
          <span className="muted">Waiting for your wallet…</span>
        ) : (
          <>
            Started it with your own wallet? <button type="button" className="link-verb" onClick={connect}>Connect it</button>
          </>
        )}
      </p>
      {state.s === "error" && <p className="connect-vendor err" role="alert">{state.message}</p>}
    </>
  );
}

/** F10: expired tabs move to the pot; the pot pays only for community tabs. */
function PotSection({ wall, data, kp, onDone }: { wall: string; data: WallRead; kp: Signer; onDone: () => void }) {
  const { cfg, posters } = data;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [pot, setPot] = useState<PotState>({ state: "idle" });
  const max = communityMax(cfg.pot, cfg.meal_price);
  const [meals, setMeals] = useState(1);
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 5_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setMeals((m) => Math.max(1, Math.min(m, max || 1))), [max]);

  const expired = expiredCount(posters, cfg.expiry_secs, now);
  const next = expired === 0 ? nextExpiry(posters, cfg.expiry_secs, now) : null;
  const busy = pot.state === "moving" || pot.state === "issuing";
  const watch = { onSlow: () => setPot((p) => (p.state === "moving" || p.state === "issuing" ? { ...p, slow: true } : p)) };

  async function move() {
    setPot({ state: "moving" });
    try {
      const { moved, hashes } = await moveExpired(wall, kp, posters, cfg.expiry_secs, watch);
      setPot({ state: "moved", count: moved, hashes });
    } catch (e) {
      setPot({ state: "error", message: messageFor(e) });
    }
    onDone();
  }

  async function issue() {
    setPot({ state: "issuing" });
    try {
      const { hash } = await sendTx(wallAt(wall, kp).issue_community({ meals }), "wall", { ...watch, label: `Issuing ${meals} community ${meals === 1 ? "tab" : "tabs"}` });
      setPot({ state: "issued", meals, hash });
    } catch (e) {
      setPot({ state: "error", message: messageFor(e) });
    }
    onDone();
  }

  return (
    <section className="console-sec" aria-label="Community pot">
      <h2>Community pot</h2>
      <p><span className="num">{fromUnits(cfg.pot)}</span> {unitOf(cfg.token)} · <span className="num">{expired}</span> expired {expired === 1 ? "tab" : "tabs"}</p>
      <button type="button" className="btn btn--secondary btn--small" disabled={expired === 0 || busy} onClick={move}>
        {pot.state === "moving" ? "Moving…" : "Move expired tabs to the pot"}
      </button>
      {next !== null && <p className="hint">The next waiting tab expires {expiresIn(next)}.</p>}
      {max > 0 && (
        <div className="pot-issue">
          <p className="field-label" id="f-community-l">Community tabs</p>
          <div className="stepper" role="group" aria-labelledby="f-community-l">
            <button type="button" className="stepper-btn" aria-label="One tab fewer" disabled={meals <= 1 || busy} onClick={() => setMeals(meals - 1)}>−</button>
            <output className="stepper-out num" aria-live="polite">{meals}</output>
            <button type="button" className="stepper-btn" aria-label="One tab more" disabled={meals >= max || busy} onClick={() => setMeals(meals + 1)}>+</button>
          </div>
          <span className="hint">up to {max}, paid from the pot</span>
          <button type="button" className="btn btn--primary btn--small" disabled={busy} onClick={issue}>
            {pot.state === "issuing" ? "Issuing…" : `Issue ${meals} community ${meals === 1 ? "tab" : "tabs"}`}
          </button>
        </div>
      )}
      <p className="hint">The pot pays only for community tabs, never out to you.</p>
      <div aria-live="polite">
        {busy && pot.slow && <p className="msg-later">Still waiting for testnet…</p>}
        {pot.state === "moved" && (
          <p className="fund-msg fund-msg--ok"><strong>Moved {pot.count} {pot.count === 1 ? "tab" : "tabs"} to the pot.</strong> {pot.hashes.map((h) => <TxLink key={h} hash={h} />)}</p>
        )}
        {pot.state === "issued" && (
          <p className="fund-msg fund-msg--ok">
            <strong>Issued {pot.meals} community {pot.meals === 1 ? "tab" : "tabs"}.</strong> Reprint the poster to put them on the wall. <TxLink hash={pot.hash} />{" "}
            <Link className="link-verb" href={`/w/${wall}/poster/${cfg.poster_count}`}>Print poster</Link>
          </p>
        )}
        {pot.state === "error" && <p className="err" role="alert">{pot.message}</p>}
      </div>
    </section>
  );
}

type PairState =
  | { state: "idle" }
  | { state: "working"; step: string }
  | { state: "shown"; url: string; scanner: string; hash: string }
  | { state: "error"; message: string };

/**
 * F11: pair a phone as a scanner. The console makes a key, funds it from the vendor's
 * wallet, registers it with add_scanner, and shows its pairing QR once; the secret is
 * never stored here. Revoke removes the key from the wall in one transaction.
 */
function ScannersSection({ wall, scanners, kp, onDone }: { wall: string; scanners: string[]; kp: Signer; onDone: () => void }) {
  const [pair, setPair] = useState<PairState>({ state: "idle" });
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeErr, setRevokeErr] = useState("");

  async function start() {
    setPair({ state: "working", step: "Creating the scanner key…" });
    try {
      const scanner = Keypair.random();
      // A wall's first redemption also stores the vendor's token balance, which costs more while rent is high.
      await createAccountFrom(kp, scanner.publicKey(), "300");
      setPair({ state: "working", step: "Registering it on the wall…" });
      const { hash } = await sendTx(wallAt(wall, kp).add_scanner({ scanner: scanner.publicKey() }), "wall");
      setPair({ state: "shown", url: pairingUrl(config.publicBaseUrl, wall, scanner), scanner: scanner.publicKey(), hash });
    } catch (e) {
      setPair({ state: "error", message: messageFor(e) });
    }
    onDone();
  }

  async function revoke(scanner: string) {
    setRevoking(scanner);
    setRevokeErr("");
    try {
      await sendTx(wallAt(wall, kp).remove_scanner({ scanner }), "wall");
      if (pair.state === "shown" && pair.scanner === scanner) setPair({ state: "idle" });
    } catch (e) {
      setRevokeErr(messageFor(e));
    }
    setRevoking(null);
    onDone();
  }

  return (
    <section className="console-sec" aria-label="Paired scanners">
      <h2>Paired scanners</h2>
      {scanners.length === 0 ? (
        <p className="muted">None. A paired phone can redeem up to your daily cap but never withdraw.</p>
      ) : (
        <ul className="scanner-list">
          {scanners.map((sc) => (
            <li key={sc}>
              <span className="mono">{shortId(sc)}</span>
              <button type="button" className="btn btn--secondary btn--small" disabled={revoking !== null} onClick={() => revoke(sc)} aria-label={`Revoke scanner ${shortId(sc)}`}>
                {revoking === sc ? "Revoking…" : "Revoke"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {revokeErr && <p className="err" role="alert">{revokeErr}</p>}
      {pair.state === "shown" ? (
        <div className="pair-once" role="status">
          <p className="msg-strong">Anyone with this QR can redeem up to your daily cap</p>
          <Qr className="pair-qr" text={pair.url} label="Pairing QR for a scanner phone" />
          <p className="hint">Open it with the counter phone’s camera. It’s shown once; Revoke ends it. <TxLink hash={pair.hash} /></p>
          <button type="button" className="btn btn--secondary btn--small" onClick={() => setPair({ state: "idle" })}>Done</button>
        </div>
      ) : (
        <button type="button" className="btn btn--secondary btn--small" disabled={pair.state === "working"} onClick={start}>
          {pair.state === "working" ? "Pairing…" : "Pair a scanner"}
        </button>
      )}
      {pair.state === "working" && <p className="msg-later" aria-live="polite">{pair.step}</p>}
      {pair.state === "error" && <p className="err" role="alert">{pair.message}</p>}
    </section>
  );
}
