import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera } from "../components/Camera";
import { Link } from "../components/Link";
import { PendingTx } from "../components/PendingTx";
import { Progress } from "../components/Progress";
import { TopBar } from "../components/TopBar";
import { TxLink } from "../components/TxLink";
import { prepare, read, sendTx, wallAt } from "../lib/chain";
import { ContractError, messageFor, WALL } from "../lib/errors";
import type { CameraState } from "../lib/camera";
import { loadScanner, vendorSigner } from "../lib/keys";
import { isWallet, type Signer } from "../lib/signer";
import { rememberRedemption } from "../lib/events";
import { myWalls, saveLastRedemption } from "../lib/store";
import { readQr, readTyped, type ScanRead } from "../lib/scan";
import { tabCode, type TabRef } from "../lib/tabcode";
import { fromUnits, unitOf } from "../lib/units";
import { dayLabel, readPoster, todayCount, utcDay, type SlotView } from "../lib/wall";
import { useWall, WallMissing } from "../lib/useWall";
import type { WallConfig } from "../contracts/wall";

type Scan =
  | { state: "idle"; codeError?: string; fromCamera?: boolean }
  | { state: "checking"; tab: TabRef }
  | { state: "card"; tab: TabRef; slot: SlotView; price: bigint }
  | { state: "redeeming"; tab: TabRef; slot: SlotView; price: bigint; hash?: string; slow?: boolean }
  | { state: "ok"; tab: TabRef; slot: SlotView; price: bigint; hash: string }
  | { state: "no"; word: string; line: string; tab?: TabRef; hash?: string }
  | { state: "error"; message: string; tab?: TabRef };

const NO_CAMERA = "No camera here. Type the tab’s code instead.";

const capLine = (cfg: WallConfig) => `Daily cap reached (${cfg.daily_cap} of ${cfg.daily_cap}), resets 00:00 UTC`;

/**
 * The signer for redemptions in this browser: the wall's vendor key, or a scanner key
 * paired for this wall and still registered on it. A paired key the wall no longer
 * lists was revoked.
 */
function signerFor(cfg: WallConfig | undefined, wall: string): { kp: Signer | null; scanner: boolean; revoked: boolean } {
  if (!cfg) return { kp: null, scanner: false, revoked: false };
  const vendor = vendorSigner(cfg.vendor);
  if (vendor) return { kp: vendor, scanner: false, revoked: false };
  const paired = loadScanner(wall);
  if (paired && cfg.scanners.includes(paired.publicKey())) return { kp: paired, scanner: true, revoked: false };
  return { kp: null, scanner: false, revoked: !!paired };
}

const REVOKED = "This phone’s scanner was revoked. Ask the vendor to pair it again.";

/** Why a slot can't be served, or null when it can. */
function refusal(slot: SlotView, cfg: WallConfig): { word: string; line: string } | null {
  const today = utcDay();
  if (slot.status === "open") return { word: "Don’t serve.", line: "This slot isn’t funded. Don’t serve from this tab." };
  if (slot.status === "redeemed") {
    const when = slot.day === today ? "today" : `on ${dayLabel(slot.day ?? 0, today)}`;
    return { word: "Don’t serve.", line: `Already redeemed ${when}. Don’t serve from this tab.` };
  }
  if (slot.status === "moved") return { word: "Don’t serve.", line: "Expired: its value moved to community tabs" };
  if (todayCount(cfg, today) >= cfg.daily_cap) return { word: "Cap reached.", line: capLine(cfg) };
  return null;
}

/** SC4 Scanner. */
export function Scanner({ wall }: { wall: string }) {
  const { data, error, refresh } = useWall(wall, { ms: 10_000 });
  const [scan, setScan] = useState<Scan>({ state: "idle" });
  const [code, setCode] = useState("");
  const [back, setBack] = useState(4);
  const [cam, setCam] = useState<CameraState>("starting");
  const lastBad = useRef({ raw: "", at: 0 });
  // The redeem call, prepared (preflighted on the RPC) while the card is on screen so the tap only signs and sends.
  const prepared = useRef<{ key: string; at: number; call: ReturnType<ReturnType<typeof wallAt>["redeem"]> } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cfg = data?.cfg;
  const who = signerFor(cfg, wall);
  const signer = who.kp;

  // After "Serve the meal.", count down and return to scanning.
  useEffect(() => {
    if (scan.state !== "ok") return;
    setBack(4);
    const t = setInterval(() => setBack((b) => b - 1), 1_000);
    return () => clearInterval(t);
  }, [scan.state]);
  useEffect(() => {
    if (scan.state === "ok" && back <= 0) next();
  }, [back, scan.state]);

  function next() {
    setCode("");
    setScan({ state: "idle" });
    if (cam !== "live") setTimeout(() => input.current?.focus(), 0);
  }

  /** Acts on a scan decided without the network: check the slot, or refuse here. */
  function act(read: ScanRead) {
    if (read.kind === "tab") check(read.tab);
    else if (read.kind === "refuse") setScan({ state: "no", word: read.word, line: read.line });
    else setScan({ state: "idle", codeError: read.message });
  }

  /** A QR read by the camera. */
  function onQr(raw: string) {
    if (scan.state !== "idle") return;
    const read = readQr(wall, raw, Object.fromEntries(myWalls().map((w) => [w.id, w.name])));
    if (read.kind === "fix") {
      // The same unreadable code still in view: say it once, not on every frame.
      const now = Date.now();
      if (lastBad.current.raw === raw && now - lastBad.current.at < 3_000) return;
      lastBad.current = { raw, at: now };
      setScan({ state: "idle", codeError: read.message, fromCamera: true });
      return;
    }
    act(read);
  }

  async function check(tab: TabRef) {
    if (!cfg) return;
    setScan({ state: "checking", tab });
    try {
      if (tab.poster > cfg.poster_count) {
        setScan({ state: "no", word: "Don’t serve.", line: "This slot isn’t funded. Don’t serve from this tab.", tab });
        return;
      }
      const view = await read(wallAt(wall).poster_view({ poster: tab.poster }), "wall");
      const fresh = await read(wallAt(wall).config(), "wall");
      const p = readPoster(view);
      const slot = p.slots[tab.slot - 1];
      const why = refusal(slot, fresh);
      if (!why && signer) {
        const call = prepare(wallAt(wall, signer).redeem({ by: signer.publicKey(), poster: tab.poster, slot: tab.slot - 1 }));
        call.catch(() => undefined); // a failed simulation is reported when Redeem is tapped
        prepared.current = { key: `${tab.poster}/${tab.slot}`, at: Date.now(), call };
      }
      setScan(why ? { state: "no", ...why, tab } : { state: "card", tab, slot, price: p.price });
    } catch (e) {
      setScan({ state: "error", message: messageFor(e), tab });
    }
  }

  function submitCode(e: FormEvent) {
    e.preventDefault();
    act(readTyped(wall, code));
  }

  async function redeem() {
    if (scan.state !== "card" || !signer || !cfg) return;
    const { tab, slot, price } = scan;
    setScan({ state: "redeeming", tab, slot, price });
    try {
      const ready = prepared.current;
      prepared.current = null;
      const fresh = ready && ready.key === `${tab.poster}/${tab.slot}` && Date.now() - ready.at < 20_000;
      const call = fresh ? ready.call : wallAt(wall, signer).redeem({ by: signer.publicKey(), poster: tab.poster, slot: tab.slot - 1 });
      const { hash } = await sendTx(call, "wall", {
        label: `Redeeming tab ${tabCode(tab)}`,
        onHash: (h) => setScan((s) => (s.state === "redeeming" ? { ...s, hash: h } : s)),
        onSlow: () => setScan((s) => (s.state === "redeeming" ? { ...s, slow: true } : s)),
      });
      rememberRedemption(wall, tab.poster, tab.slot, hash);
      saveLastRedemption(wall, { poster: tab.poster, slot: tab.slot, price: fromUnits(price), hash, at: Date.now() });
      setScan({ state: "ok", tab, slot, price, hash });
      refresh();
    } catch (e) {
      const hash = (e as { hash?: string }).hash;
      if (e instanceof ContractError && e.code === WALL.DailyCapReached) setScan({ state: "no", word: "Cap reached.", line: capLine(cfg), tab, hash });
      else if (e instanceof ContractError && e.code === WALL.NotAuthorized && who.scanner) setScan({ state: "no", word: "Don’t serve.", line: REVOKED, tab, hash });
      else if (e instanceof ContractError && e.code !== WALL.TooFewFunds) setScan({ state: "no", word: "Don’t serve.", line: messageFor(e), tab, hash });
      else setScan({ state: "error", message: messageFor(e), tab });
      refresh();
    }
  }

  if (error instanceof WallMissing) {
    return (
      <div className="app">
        <TopBar phone note="Scanner" />
        <main id="main" className="phone-page phone-body" role="alert">
          <h1 className="phone-title">This wall doesn’t exist on testnet.</h1>
          <Link className="btn btn--primary" href="/">Home</Link>
        </main>
      </div>
    );
  }

  const today = cfg ? todayCount(cfg) : 0;
  const card = scan.state === "card" || scan.state === "redeeming" ? scan : null;
  const codeOf = (t?: TabRef) => (t ? tabCode(t) : "");

  return (
    <div className="app">
      <TopBar phone note={cfg ? <><span className="num">{today}</span> of {cfg.daily_cap} today</> : "Scanner"} />
      <main id="main" className="phone-page phone-body scan">
        <h1 className="sr-only">Scan a tab{cfg ? ` · ${cfg.name}` : ""}</h1>
        <PendingTx onConfirmed={() => refresh()} />
        {cfg && !signer && who.revoked && (
          <div className="banner banner--err" role="alert">
            <p><strong>{REVOKED}</strong> It can still read tabs, but not redeem them.</p>
          </div>
        )}
        {cfg && !signer && !who.revoked && (
          <div className="banner banner--err" role="alert">
            <p><strong>This browser doesn’t hold the vendor key for this wall.</strong> Only the vendor, or a scanner they paired, can redeem.</p>
            <Link className="link-verb" href={`/w/${wall}`}>Open the donor view</Link>
          </div>
        )}
        {!cfg && <div className="cam"><Progress label="Loading" /><p>Loading wall…</p></div>}

        {cfg && signer && (
          <div className="cam" hidden={scan.state !== "idle" && scan.state !== "checking"}>
            <Camera scanning={scan.state === "idle"} hint={scan.state === "checking" ? "Checking tab…" : "Point at a tab’s QR, or type its code"} onCode={onQr} onState={setCam} />
          </div>
        )}
        {scan.state === "checking" && (cam !== "live" || !signer) && <div className="cam"><Progress label="Checking" /><p className="msg-strong">Checking tab…</p></div>}
        {scan.state === "checking" && cam === "live" && signer && <Progress label="Checking tab" />}

        {card && cfg && (
          <div className="tabcard-wrap">
            <article className={`tabcard${scan.state === "redeeming" ? " tabcard--busy" : ""}`} aria-label="Tab read" data-fund={card.slot.fund}>
              <p className="tabcard-wall">{cfg.name}</p>
              <p className="tabcard-slot"><span className="tabcard-n num">{card.tab.slot}</span><span>Poster {card.tab.poster} · slot {card.tab.slot} · <span className="mono">{codeOf(card.tab)}</span></span></p>
              <p className="tabcard-status">Funded, not redeemed</p>
              <p className="tabcard-price"><span className="num">{fromUnits(card.price)}</span> {unitOf(cfg?.token)}</p>
              {(card.slot.funding?.note || card.slot.funding?.name) && (
                <blockquote className="tabcard-note">
                  {card.slot.funding?.note && <p>{card.slot.funding.note}</p>}
                  {card.slot.funding?.name && <footer>{card.slot.funding.name}</footer>}
                </blockquote>
              )}
              <p className="tabcard-today muted"><span className="num">{today}</span> of {cfg.daily_cap} redeemed today</p>
            </article>
            {scan.state === "card" ? (
              <>
                <button type="button" className="btn btn--primary btn--redeem" onClick={redeem} disabled={!signer}>Redeem</button>
                <button type="button" className="btn btn--secondary btn--small" onClick={next}>Next tab</button>
              </>
            ) : (
              <>
                <Progress label="Redeeming" />
                <button type="button" className="btn btn--primary btn--redeem" disabled>Redeeming…</button>
                {scan.state === "redeeming" && scan.slow && scan.hash && <p className="msg-later">Still waiting. <TxLink hash={scan.hash} /></p>}
              </>
            )}
          </div>
        )}

        {scan.state === "ok" && (
          <div className="verdict verdict--ok" role="status">
            <p className="verdict-word">Serve the meal.</p>
            <p className="verdict-line">Paid {fromUnits(scan.price)} {unitOf(cfg?.token)}. Poster {scan.tab.poster}, slot {scan.tab.slot}. Serve the meal.</p>
            <TxLink hash={scan.hash} />
            {(scan.slot.funding?.note || scan.slot.funding?.name) && (
              <blockquote className="verdict-note" data-fund={scan.slot.fund}>
                {scan.slot.funding?.note && <p>{scan.slot.funding.note}</p>}
                {scan.slot.funding?.name && <footer>{scan.slot.funding.name}</footer>}
              </blockquote>
            )}
            <p className="verdict-next">Back to the camera in {Math.max(back, 0)} s</p>
          </div>
        )}

        {scan.state === "no" && (
          <div className="verdict verdict--no" role="alert">
            <p className="verdict-word">{scan.word}</p>
            <p className="verdict-line">{scan.line}</p>
            {scan.tab && <p className="verdict-meta">Poster {scan.tab.poster}, slot {scan.tab.slot} · <span className="mono">{codeOf(scan.tab)}</span></p>}
            {scan.hash && <TxLink hash={scan.hash} />}
            <button type="button" className="btn btn--secondary" onClick={next}>Next tab</button>
          </div>
        )}

        {scan.state === "error" && (
          <div className="banner banner--err" role="alert">
            <p><strong>{scan.message}</strong></p>
            <p>
              {scan.tab && <button type="button" className="btn btn--secondary btn--small" onClick={() => check(scan.tab!)}>Retry</button>}{" "}
              <button type="button" className="btn btn--secondary btn--small" onClick={next}>Next tab</button>
            </p>
          </div>
        )}

        {(scan.state === "idle" || scan.state === "error") && cfg && (
          <>
            {signer && (cam === "denied" || cam === "none" || cam === "insecure") && (
              <div className="banner banner--err" role="alert">
                <p><strong>{NO_CAMERA}</strong> To scan, allow the camera for this site in your browser’s settings. Phones need the live HTTPS link; a plain-HTTP local address can’t use the camera.</p>
              </div>
            )}
            {scan.state === "idle" && scan.codeError && <div className="banner banner--err" role="alert"><p><strong>{scan.codeError}</strong></p></div>}
            <form className="typed" onSubmit={submitCode} noValidate>
              <label htmlFor="f-code">Or type the code</label>
              <div className="typed-row">
                <input ref={input} className="input mono typed-input" id="f-code" name="code" placeholder="1-2-K" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                  aria-describedby="f-code-h" aria-invalid={scan.state === "idle" && !!scan.codeError && !scan.fromCamera} value={code} onChange={(e) => setCode(e.target.value)} />
                <button type="submit" className="btn btn--secondary">Check</button>
              </div>
              <span className="hint" id="f-code-h">poster-slot-check, printed under each QR</span>
            </form>
          </>
        )}
        {!who.scanner && !who.revoked && <Link className="link-verb" href={`/v/${wall}`}>Back to the console</Link>}
        {isWallet(signer) && <p className="key-note">Your wallet ({signer.name}) is this wall’s vendor: approve each redemption in it.</p>}
        {who.scanner && <p className="key-note">This phone is a paired scanner: it redeems up to the daily cap, and every payout goes to the vendor.</p>}
      </main>
    </div>
  );
}
