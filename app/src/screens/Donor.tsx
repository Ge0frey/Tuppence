import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "../components/Link";
import { PendingTx } from "../components/PendingTx";
import { Progress } from "../components/Progress";
import { Sheet } from "../components/Sheet";
import { TopBar } from "../components/TopBar";
import { TxLink, TxRefLink } from "../components/TxLink";
import { fundingTx, redemptionTx, useTxRef } from "../lib/events";
import { config } from "../config";
import { read, sendTx, tokenAt, wallAt } from "../lib/chain";
import { ContractError, messageFor, WALL } from "../lib/errors";
import { shortId } from "../lib/explorer";
import { ensureWallet, FaucetBusy, loadSigner } from "../lib/keys";
import { connectOwnWallet, forgetOwnWallet } from "../lib/ownWallet";
import { isWallet, type Signer } from "../lib/signer";
import { expiredCount, moveExpired } from "../lib/pot";
import { fromUnits, unitOf } from "../lib/units";
import { dayLabel, fundColor, readPoster, utcDay, type SlotView } from "../lib/wall";
import { useWall, WallMissing, type WallRead } from "../lib/useWall";

const COLOR_NAMES = ["tomato", "yellow", "lilac", "mint", "pink"];
const bytes = (s: string) => new TextEncoder().encode(s).length;

type Wallet = { state: "none" } | { state: "working"; label: string } | { state: "ready"; kp: Signer; balance: bigint } | { state: "error"; message: string; own?: boolean };
type Fund = { state: "idle" } | { state: "sending"; hash?: string; slow?: boolean } | { state: "done"; meals: number; hash: string } | { state: "error"; message: string; topUp?: boolean; hash?: string };

/** SC6 Donor view. */
export function Donor({ wall }: { wall: string }) {
  const { data, error, failures, loading, refresh } = useWall(wall);
  const [posterN, setPosterN] = useState<number | null>(null);
  const [wallet, setWallet] = useState<Wallet>(() => (loadSigner("donor") ? { state: "working", label: "Reading your wallet…" } : { state: "none" }));
  const [meals, setMeals] = useState(3);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [fund, setFund] = useState<Fund>({ state: "idle" });
  const [selected, setSelected] = useState<number | null>(null);
  const [just, setJust] = useState<Set<number>>(new Set());
  const [announce, setAnnounce] = useState("");
  const prev = useRef<Map<string, string>>(new Map());

  const me = wallet.state === "ready" ? wallet.kp.publicKey() : loadSigner("donor")?.publicKey() ?? null;
  // The team's showcase walls (Harbour Lane and the USDC wall) are read-only here.
  const showcase = config.showcaseWalls.includes(wall) || wall === config.usdcWall;
  const cfg = data?.cfg;
  const shownPoster = posterN ?? cfg?.poster_count ?? 1;
  const poster = useMemo(() => {
    const v = data?.posters[shownPoster - 1];
    return v ? readPoster(v, me) : null;
  }, [data, shownPoster, me]);

  // A slot that turns redeemed between two reads lifts off and is announced.
  useEffect(() => {
    if (!poster) return;
    const fresh: number[] = [];
    for (const s of poster.slots) {
      const key = `${poster.id}:${s.n}`;
      if (prev.current.get(key) === "funded" && s.status === "redeemed") fresh.push(s.n);
      prev.current.set(key, s.status);
    }
    if (fresh.length) {
      setJust(new Set(fresh));
      setAnnounce(fresh.map((n) => `Slot ${n} was redeemed today.`).join(" "));
      const t = setTimeout(() => setJust(new Set()), 600);
      return () => clearTimeout(t);
    }
  }, [poster]);

  async function refreshBalance(kp: Signer) {
    const balance = await read(tokenAt(config.demoTokenId).balance({ id: kp.publicKey() }), "token");
    setWallet({ state: "ready", kp, balance });
    return balance;
  }

  function restore() {
    const kp = loadSigner("donor");
    if (!kp) return setWallet({ state: "none" });
    refreshBalance(kp).catch(() => setWallet({ state: "none" }));
  }
  useEffect(restore, []);

  async function getWallet() {
    setWallet({ state: "working", label: "Getting your demo wallet and 100 demo dollars…" });
    try {
      const kp = await ensureWallet("donor");
      let balance = await read(tokenAt(config.demoTokenId).balance({ id: kp.publicKey() }), "token");
      if (balance < 100n * 10_000_000n) {
        await sendTx(tokenAt(config.demoTokenId, kp).faucet({ to: kp.publicKey() }), "token");
        balance = await read(tokenAt(config.demoTokenId).balance({ id: kp.publicKey() }), "token");
      }
      setWallet({ state: "ready", kp, balance });
    } catch (e) {
      setWallet({ state: "error", message: e instanceof FaucetBusy ? e.message : messageFor(e, "token") });
    }
  }

  /** F14: the person's own wallet signs instead of a demo key; it starts with what it holds. */
  async function useOwnWallet() {
    setWallet({ state: "working", label: "Waiting for your wallet…" });
    try {
      const own = await connectOwnWallet("donor");
      if (!own) return restore();
      setWallet({ state: "working", label: "Reading your wallet on testnet…" });
      await ensureWallet("donor");
      await refreshBalance(own);
      setFund({ state: "idle" });
    } catch (e) {
      setWallet({ state: "error", message: e instanceof FaucetBusy ? e.message : messageFor(e, "token"), own: true });
    }
  }

  function disconnect() {
    forgetOwnWallet("donor");
    setFund({ state: "idle" });
    restore();
  }

  /** The stepper: a new amount replaces an earlier success message. */
  function changeMeals(by: number) {
    setMeals((m) => Math.min(10, Math.max(1, m + by)));
    setFund((f) => (f.state === "done" ? { state: "idle" } : f));
  }

  async function topUp() {
    if (wallet.state !== "ready") return getWallet();
    const kp = wallet.kp;
    setWallet({ state: "working", label: isWallet(kp) ? "Approve 100 demo dollars from the testnet faucet in your wallet…" : "Getting 100 demo dollars…" });
    try {
      await sendTx(tokenAt(config.demoTokenId, kp).faucet({ to: kp.publicKey() }), "token");
      await refreshBalance(kp);
      setFund({ state: "idle" });
    } catch (e) {
      // A connected wallet stays connected: the top-up can simply be tried again.
      if (isWallet(kp)) {
        await refreshBalance(kp).catch(() => {});
        return setFund({ state: "error", message: messageFor(e, "token"), topUp: true });
      }
      setWallet({ state: "error", message: messageFor(e, "token") });
    }
  }

  const price = cfg?.meal_price ?? 0n;
  const total = price * BigInt(meals);
  // The contract counts bytes; the field's own limit counts characters, so only accented
  // letters and emoji can reach these errors.
  const nameErr = bytes(name.trim()) > 24 ? "Too long for the tab: accented letters and emoji take more room." : "";
  const noteErr = bytes(note.trim()) > 80 ? "Too long for the tab: accented letters and emoji take more room." : "";
  const covers = wallet.state === "ready" && wallet.balance >= total;
  const canFund = !showcase && !!cfg && covers && !nameErr && !noteErr && fund.state !== "sending";

  async function submitFund(e: FormEvent) {
    e.preventDefault();
    if (wallet.state !== "ready" || !cfg) return;
    if (!covers) {
      setFund({ state: "error", message: `Not enough demo dollars for ${meals} meals.`, topUp: true });
      return;
    }
    const kp = wallet.kp;
    setFund({ state: "sending" });
    try {
      const { hash } = await sendTx(wallAt(wall, kp).fund({ donor: kp.publicKey(), meals, name: name.trim(), note: note.trim() }), "wall", {
        label: `Funding ${meals} ${meals === 1 ? "meal" : "meals"}`,
        onHash: (h) => setFund({ state: "sending", hash: h }),
        onSlow: () => setFund((f) => (f.state === "sending" ? { ...f, slow: true } : f)),
      });
      setFund({ state: "done", meals, hash });
      setPosterN(null);
      refreshBalance(kp).catch(() => {});
    } catch (err) {
      const tooFew = err instanceof ContractError && err.code === WALL.TooFewFunds;
      setFund({
        state: "error",
        message: tooFew ? `Not enough demo dollars for ${meals} meals.` : messageFor(err),
        topUp: tooFew,
        hash: (err as { hash?: string }).hash,
      });
    }
  }

  const today = utcDay();
  const activity = useActivity(data?.posters ?? [], today);

  if (error instanceof WallMissing) {
    return (
      <div className="app">
        <TopBar note="Testnet · demo dollars" />
        <main id="main" className="phone-page phone-body" role="alert">
          <h1 className="phone-title">This wall doesn’t exist on testnet.</h1>
          <Link className="btn btn--primary" href="/">Home</Link>
        </main>
      </div>
    );
  }

  const sel: SlotView | undefined = selected && poster ? poster.slots[selected - 1] : undefined;
  const nextColor = cfg ? COLOR_NAMES[fundColor(cfg.funding_count + 1)] : null;
  const empty = !!cfg && cfg.funding_count === 0;
  const short = wallet.state === "ready" && !covers && fund.state !== "sending" && !showcase;

  return (
    <div className="app">
      <TopBar note={`Testnet · ${unitOf(cfg?.token)}`}>
        <nav className="topbar-tabs" aria-label="Wall sections">
          <a href="#wall" aria-current="true">Wall</a>
          <a href="#fund">Fund</a>
          <a href="#activity">Activity</a>
        </nav>
      </TopBar>
      <main id="main" className={`donor frame-wide${loading && !data ? " donor--loading" : ""}`}>
        <section className="donor-sheet" id="wall" aria-labelledby="wall-name">
          <div className="sheet-head">
            <h1 id="wall-name" className="sheet-title">{cfg?.name ?? "Loading wall…"}</h1>
            {cfg && <p className="sheet-price"><span className="num">{fromUnits(cfg.meal_price)}</span> {unitOf(cfg.token)} a meal</p>}
            {cfg && cfg.poster_count > 1 && (
              <label className="poster-pick">
                <span className="sr-only">Poster</span>
                <select className="input input--small" value={shownPoster} onChange={(e) => setPosterN(Number(e.target.value))}>
                  {Array.from({ length: cfg.poster_count }, (_, i) => <option key={i} value={i + 1}>Poster {i + 1}</option>)}
                </select>
              </label>
            )}
          </div>
          {poster ? (
            <Sheet slots={poster.slots} className="donor-grid" tags just={just} onSelect={(s) => setSelected(s.n)} label={`Poster ${poster.id}`} />
          ) : (
            <Sheet slots={Array.from({ length: 64 }, (_, i) => ({ n: i + 1, status: "open" as const, yours: false }))} className="donor-grid" label="Loading wall" />
          )}
          <dl className="selvage sheet-foot">
            <div><dt>Funded</dt><dd><span className="num">{poster?.counts.funded ?? 0}</span></dd></div>
            <div><dt>Redeemed</dt><dd><span className="num">{poster?.counts.redeemed ?? 0}</span></dd></div>
            <div><dt>Waiting</dt><dd><span className="num">{poster?.counts.waiting ?? 0}</span></dd></div>
            <div className="selvage-id"><dt>Wall</dt><dd className="mono">{shortId(wall)}</dd></div>
          </dl>
          <p className="slot-detail" aria-live="polite">
            {sel && poster ? <SlotDetail wall={wall} poster={poster.id} s={sel} today={today} /> : "Select a funded or redeemed slot to see its day, name, note and transactions."}
          </p>
          {data && !showcase && <MoveExpired wall={wall} data={data} onDone={refresh} />}
          <p className="sr-only" aria-live="polite">{announce}</p>
        </section>

        <section className="fund" id="fund" aria-labelledby="fund-h">
          <h2 id="fund-h" className="fund-h">
            Fund meals{nextColor && !showcase && <span className="fund-h-color"> · your meals will be {nextColor}</span>}
          </h2>
          <PendingTx onConfirmed={() => (refresh(), restore())} />
          {showcase && (
            <div className="fund-msg"><p className="msg-strong">This is the Tuppence team’s showcase. Start your own demo wall</p><Link className="btn btn--primary btn--small" href="/new">Start a demo wall</Link></div>
          )}
          {loading && !data && <div className="fund-msg"><Progress label="Loading" /><p>Loading wall…</p></div>}
          {failures >= 3 && data && <div className="fund-msg" role="status"><p className="msg-later">Live updates paused, retrying</p></div>}
          {failures >= 3 && !data && !(error instanceof WallMissing) && <div className="fund-msg" role="alert"><p className="msg-strong msg-danger">Can’t reach Stellar testnet.</p></div>}
          {empty && fund.state === "idle" && !showcase && <div className="fund-msg"><p className="msg-strong">Be the first to fund a meal here</p></div>}
          {fund.state === "sending" && (
            <div className="fund-msg"><Progress label="Funding" /><p>Funding {meals} {meals === 1 ? "meal" : "meals"}…</p>{fund.slow && fund.hash && <p className="msg-later">Still waiting. <TxLink hash={fund.hash} /></p>}</div>
          )}
          {fund.state === "done" && (
            <div className="fund-msg fund-msg--ok" role="status"><p className="msg-strong">{fund.meals} {fund.meals === 1 ? "meal" : "meals"} funded</p><TxLink hash={fund.hash} /></div>
          )}
          {short && fund.state !== "error" && (
            <div className="fund-msg" role="alert">
              <p className="msg-strong msg-danger">Not enough demo dollars for {meals} {meals === 1 ? "meal" : "meals"}.</p>
              <button type="button" className="btn btn--secondary btn--small" onClick={topUp}>Top up</button>
            </div>
          )}
          {fund.state === "error" && (
            <div className="fund-msg" role="alert">
              <p className="msg-strong msg-danger">{fund.message}</p>
              {fund.hash && <TxLink hash={fund.hash} />}
              {fund.topUp ? <button type="button" className="btn btn--secondary btn--small" onClick={topUp}>Top up</button>
                : <button type="button" className="btn btn--secondary btn--small" onClick={() => setFund({ state: "idle" })}>Retry</button>}
            </div>
          )}

          {!showcase && (
            <>
              <div className="fund-wallet">
                {wallet.state === "none" && (
                  <p className="fund-wallet-none">
                    No wallet yet. <button type="button" className="btn btn--secondary btn--small" onClick={getWallet}>Get demo wallet</button>{" "}
                    <button type="button" className="link-verb" onClick={useOwnWallet}>Use my own wallet</button>
                  </p>
                )}
                {wallet.state === "working" && <div className="fund-msg"><Progress label="Working" /><p>{wallet.label}</p></div>}
                {wallet.state === "error" && (
                  <p className="fund-wallet-none" role="alert">
                    <span className="err">{wallet.message}</span>{" "}
                    {wallet.own ? (
                      <>
                        <button type="button" className="btn btn--secondary btn--small" onClick={useOwnWallet}>Try my wallet again</button>{" "}
                        <button type="button" className="link-verb" onClick={getWallet}>Use a demo wallet</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn btn--secondary btn--small" onClick={getWallet}>Retry</button>{" "}
                        <button type="button" className="link-verb" onClick={useOwnWallet}>Use my own wallet</button>
                      </>
                    )}
                  </p>
                )}
                {wallet.state === "ready" && !isWallet(wallet.kp) && (
                  <p>
                    Demo wallet, testnet only · balance <strong className="num">{fromUnits(wallet.balance)}</strong> demo dollars{" "}
                    <button type="button" className="link-verb" onClick={useOwnWallet}>Use my own wallet</button>
                  </p>
                )}
                {wallet.state === "ready" && isWallet(wallet.kp) && (
                  <p className="own-wallet">
                    Your wallet ({wallet.kp.name}), on testnet · <span className="mono">{shortId(wallet.kp.publicKey())}</span> · balance <strong className="num">{fromUnits(wallet.balance)}</strong> demo dollars{" "}
                    <button type="button" className="link-verb" onClick={disconnect}>Disconnect</button>
                  </p>
                )}
              </div>
              <form className="fund-form" onSubmit={submitFund} noValidate>
                <div className="field">
                  <span className="field-label" id="f-meals-l">Meals</span>
                  <div className="stepper" role="group" aria-labelledby="f-meals-l">
                    <button type="button" className="stepper-btn" aria-label="One meal fewer" disabled={meals <= 1} onClick={() => changeMeals(-1)}>−</button>
                    <output className="stepper-out num" aria-live="polite">{meals}</output>
                    <button type="button" className="stepper-btn" aria-label="One meal more" disabled={meals >= 10} onClick={() => changeMeals(1)}>+</button>
                  </div>
                  <span className="hint">1–10 at a time</span>
                </div>
                <p className="fund-total">Total <strong><span className="num">{fromUnits(total)}</span> demo dollars</strong></p>
                <div className="field">
                  <label htmlFor="f-donor">Your name <span className="hint">optional, up to 24</span></label>
                  <input className="input" id="f-donor" name="donor" maxLength={24} value={name} aria-invalid={!!nameErr} aria-describedby={nameErr ? "f-donor-err" : undefined} onChange={(e) => setName(e.target.value)} />
                  {nameErr && <span className="err" id="f-donor-err">{nameErr}</span>}
                </div>
                <div className="field">
                  <label htmlFor="f-note">A note for the tab <span className="hint">optional, up to 80</span></label>
                  <input className="input" id="f-note" name="note" maxLength={80} value={note} aria-invalid={!!noteErr} aria-describedby={noteErr ? "f-note-err" : undefined} onChange={(e) => setNote(e.target.value)} />
                  {noteErr && <span className="err" id="f-note-err">{noteErr}</span>}
                </div>
                <button type="submit" className="btn btn--primary btn--big" disabled={!canFund}>
                  Fund {meals} {meals === 1 ? "meal" : "meals"}
                </button>
              </form>
            </>
          )}
          <Link className="link-verb fund-print" href={`/w/${wall}/poster/${shownPoster}`}>Print poster</Link>
        </section>

        <section className="activity" id="activity" aria-labelledby="act-h">
          <h2 id="act-h" className="activity-h">Activity, by day</h2>
          <ol className="activity-list">
            {activity.length === 0 ? <li className="muted">Nothing yet.</li> : activity.map((a, i) => (
              <li key={i} data-fund={a.fund}><span>{a.day}</span><span>{a.text}</span></li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}

/** A selected slot: who funded it and when, its state, and both transactions with links. */
function SlotDetail({ wall, poster, s, today }: { wall: string; poster: number; s: SlotView; today: number }) {
  const f = s.funding;
  const funded = s.fundedAt ? dayLabel(Math.floor(s.fundedAt / 86_400), today) : "";
  const who = f?.community ? "Community tab" : f?.name || "Anonymous donor";
  const redeemed = s.status === "redeemed" && s.day !== undefined;
  const status = redeemed ? `redeemed ${s.day === today ? "today" : `on ${dayLabel(s.day!, today)}`}` : s.status === "moved" ? "moved to community tabs" : "waiting";
  const fundRef = useTxRef(f ? () => fundingTx(wall, f.id, Number(f.at)) : null, f ? `f${f.id}` : "none");
  const redeemRef = useTxRef(redeemed ? () => redemptionTx(wall, poster, s.n, s.day!) : null, redeemed ? `r${poster}/${s.n}` : "none");
  if (s.status === "open") return <><strong>Slot {s.n}</strong> · open for a donor</>;
  return (
    <>
      <strong>Slot {s.n}</strong> · {status}
      {redeemed && <> <TxRefLink txRef={redeemRef} wall={wall} /></>} · {who}{f?.note ? `: “${f.note}”` : ""} · funded {funded}
      {f && <> <TxRefLink txRef={fundRef} wall={wall} /></>}
    </>
  );
}

interface Activity { day: string; text: string; fund?: string }

function useActivity(posters: { poster: { id: number; slots: { funding: number; redeemed_day: number }[]; redeemed: bigint }; fundings: { id: number; name: string; count: number; at: bigint; community: boolean }[] }[], today: number): Activity[] {
  return useMemo(() => {
    const rows: (Activity & { key: number })[] = [];
    const seen = new Set<number>();
    for (const v of posters) {
      for (const f of v.fundings) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        const day = Math.floor(Number(f.at) / 86_400);
        const who = f.community ? "Community tabs" : f.name || "Someone";
        rows.push({ key: Number(f.at), day: dayLabel(day, today), text: `${who} funded ${f.count} ${f.count === 1 ? "meal" : "meals"}`, fund: String(fundColor(f.id)) });
      }
      v.poster.slots.forEach((s, i) => {
        if (((v.poster.redeemed >> BigInt(i)) & 1n) === 1n) {
          rows.push({ key: s.redeemed_day * 86_400 + 86_399, day: dayLabel(s.redeemed_day, today), text: `Slot ${i + 1}${v.poster.id > 1 ? ` (poster ${v.poster.id})` : ""} redeemed`, fund: String(fundColor(s.funding)) });
        }
      });
    }
    return rows.sort((a, b) => b.key - a.key).slice(0, 20).map(({ key: _k, ...r }) => r);
  }, [posters, today]);
}


type MoveState = { state: "idle" } | { state: "moving" } | { state: "moved"; count: number; hashes: string[] } | { state: "error"; message: string };

/** F10 on the donor view: anyone may move tabs past the wall's expiry into the community pot. */
function MoveExpired({ wall, data, onDone }: { wall: string; data: WallRead; onDone: () => void }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [move, setMove] = useState<MoveState>({ state: "idle" });
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 5_000);
    return () => clearInterval(t);
  }, []);
  const expired = expiredCount(data.posters, data.cfg.expiry_secs, now);
  if (expired === 0 && move.state === "idle") return null;

  async function run() {
    setMove({ state: "moving" });
    try {
      // Any testnet account can sign; a new demo wallet needs only its starting XLM for the fee.
      const kp = await ensureWallet("donor");
      const { moved, hashes } = await moveExpired(wall, kp, data.posters, data.cfg.expiry_secs);
      setMove({ state: "moved", count: moved, hashes });
    } catch (e) {
      setMove({ state: "error", message: e instanceof FaucetBusy ? e.message : messageFor(e) });
    }
    onDone();
  }

  return (
    <div className={`pot-move${move.state === "moved" ? " pot-move--done" : ""}`} aria-live="polite">
      {move.state === "moved" ? (
        <p className="fund-msg fund-msg--ok">
          <strong>Moved {move.count} {move.count === 1 ? "tab" : "tabs"} to community tabs.</strong> The vendor can reissue their value only as meals. {move.hashes.map((h) => <TxLink key={h} hash={h} />)}
        </p>
      ) : (
        <>
          <p><strong>{expired} {expired === 1 ? "tab has" : "tabs have"} passed this wall’s expiry.</strong> Anyone can move their value to the community pot; the vendor reissues it only as community tabs.</p>
          <button type="button" className="btn btn--secondary btn--small" disabled={move.state === "moving" || expired === 0} onClick={run}>
            {move.state === "moving" ? "Moving…" : "Move to community pot"}
          </button>
          {move.state === "error" && <p className="err" role="alert">{move.message}</p>}
        </>
      )}
    </div>
  );
}
