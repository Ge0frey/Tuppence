import { useEffect, useState, type FormEvent } from "react";
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import { PendingTx } from "../components/PendingTx";
import { Progress } from "../components/Progress";
import type { Pending } from "../lib/pending";
import { TopBar } from "../components/TopBar";
import { TxLink } from "../components/TxLink";
import { config } from "../config";
import { factoryAt, sendTx } from "../lib/chain";
import { messageFor } from "../lib/errors";
import { contractUrl, shortId } from "../lib/explorer";
import { ensureWallet, FaucetBusy, loadSigner, xlmBalance } from "../lib/keys";
import { connectOwnWallet, forgetOwnWallet } from "../lib/ownWallet";
import { isWallet, type Signer } from "../lib/signer";
import { rememberWall } from "../lib/store";
import { toUnits, xlm } from "../lib/units";
import { navigate } from "../router";

const EXPIRY = { "5m": 300n, "1d": 86_400n, "60d": 5_184_000n } as const;
type Expiry = keyof typeof EXPIRY;
const bytes = (s: string) => new TextEncoder().encode(s).length;

type Wallet =
  | { state: "none" }
  | { state: "creating"; label: string }
  | { state: "ready"; kp: Signer; xlm: bigint | null }
  | { state: "error"; message: string; own?: boolean };

type Deploy =
  | { state: "idle" }
  | { state: "sending"; hash?: string; slow?: boolean }
  | { state: "done"; wall: string; hash: string }
  | { state: "error"; message: string; hash?: string };

export function validate(name: string, price: string, cap: string) {
  const errors: { name?: string; price?: string; cap?: string } = {};
  const n = name.trim();
  if (!n) errors.name = "Give the wall a name.";
  else if (bytes(n) > 32) errors.name = "Up to 32 characters.";
  const units = toUnits(price);
  if (units === null || units <= 0n) errors.price = "A price above 0.";
  const c = Number(cap);
  if (!/^\d+$/.test(cap.trim()) || c < 1 || c > 200) errors.cap = "A whole number from 1 to 200.";
  return { errors, units, cap: c, name: n };
}

/** SC2 Start a wall. */
export function StartWall() {
  const [wallet, setWallet] = useState<Wallet>({ state: "none" });
  const [deploy, setDeploy] = useState<Deploy>({ state: "idle" });
  const [name, setName] = useState("Corner Stall");
  const [price, setPrice] = useState("5");
  const [cap, setCap] = useState("20");
  const [expiry, setExpiry] = useState<Expiry>("5m");
  const [touched, setTouched] = useState(false);

  function restore(live = () => true) {
    const kp = loadSigner("vendor");
    if (!kp) return setWallet({ state: "none" });
    setWallet({ state: "creating", label: "Reading your wallet…" });
    xlmBalance(kp.publicKey()).then((b) => {
      if (!live()) return;
      setWallet(b === null ? { state: "none" } : { state: "ready", kp, xlm: b });
    });
  }
  useEffect(() => {
    let live = true;
    restore(() => live);
    return () => {
      live = false;
    };
  }, []);

  /** F14: start the wall with the person's own wallet as its vendor. */
  async function useOwnWallet() {
    setWallet({ state: "creating", label: "Waiting for your wallet…" });
    try {
      const own = await connectOwnWallet("vendor");
      if (!own) return restore();
      setWallet({ state: "creating", label: "Reading your wallet on testnet…" });
      await ensureWallet("vendor");
      setWallet({ state: "ready", kp: own, xlm: await xlmBalance(own.publicKey()) });
    } catch (e) {
      setWallet({ state: "error", message: e instanceof FaucetBusy ? e.message : messageFor(e), own: true });
    }
  }

  function disconnect() {
    forgetOwnWallet("vendor");
    restore();
  }

  async function createWallet() {
    setWallet({ state: "creating", label: "Creating your wallet…" });
    try {
      const kp = await ensureWallet("vendor");
      setWallet({ state: "ready", kp, xlm: await xlmBalance(kp.publicKey()) });
    } catch (e) {
      setWallet({ state: "error", message: e instanceof FaucetBusy ? e.message : messageFor(e) });
    }
  }

  const v = validate(name, price, cap);
  const valid = Object.keys(v.errors).length === 0;
  const canCreate = wallet.state === "ready" && valid && deploy.state !== "sending" && deploy.state !== "done";

  async function createWall(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (wallet.state !== "ready" || !valid || v.units === null) return;
    const kp = wallet.kp;
    setDeploy({ state: "sending" });
    try {
      const { result, hash } = await sendTx(
        factoryAt(kp).create_wall({
          vendor: kp.publicKey(),
          token: config.demoTokenId,
          name: v.name,
          meal_price: v.units,
          daily_cap: v.cap,
          expiry_secs: EXPIRY[expiry],
        }),
        "factory",
        {
          label: `Deploying ${v.name}`,
          wallName: v.name,
          onHash: (h) => setDeploy({ state: "sending", hash: h }),
          onSlow: () => setDeploy((d) => (d.state === "sending" ? { ...d, slow: true } : d)),
        },
      );
      rememberWall({ id: result, name: v.name, at: Date.now() });
      setDeploy({ state: "done", wall: result, hash });
    } catch (err) {
      setDeploy({ state: "error", message: messageFor(err, "factory"), hash: (err as { hash?: string }).hash });
    }
  }

  /** A wall deployed before the page reloaded: its address is the transaction's return value. */
  function resumed(p: Pending, r: rpc.Api.GetSuccessfulTransactionResponse) {
    if (!p.wallName || !r.returnValue) return;
    const id = String(scValToNative(r.returnValue));
    rememberWall({ id, name: p.wallName, at: p.at });
    setDeploy({ state: "done", wall: id, hash: p.hash });
  }

  const showErr = (k: "name" | "price" | "cap") => (touched || k !== "name") && v.errors[k];

  return (
    <div className="app">
      <TopBar phone note="Testnet demo" />
      <main id="main" className="phone-page phone-body">
        <h1 className="phone-title">Start a wall</h1>
        <PendingTx onConfirmed={resumed} />
        <div className="wallet">
          {wallet.state === "none" && (
            <div className="wallet-box">
              <p>No wallet in this browser yet.</p>
              <button type="button" className="btn btn--primary btn--big" onClick={createWallet}>Create demo wallet</button>
              <p className="hint muted">A testnet key, made and kept in this browser. Nothing to install.</p>
              <button type="button" className="link-verb" onClick={useOwnWallet}>Use my own wallet</button>
            </div>
          )}
          {wallet.state === "creating" && (
            <div className="wallet-box">
              <Progress label="Working" />
              <p className="msg-strong">{wallet.label}</p>
            </div>
          )}
          {wallet.state === "error" && (
            <div className="wallet-box" role="alert">
              <p className="msg-strong msg-danger">{wallet.message}</p>
              {wallet.own ? (
                <>
                  <button type="button" className="btn btn--secondary" onClick={useOwnWallet}>Try my wallet again</button>
                  <button type="button" className="link-verb" onClick={createWallet}>Use a demo wallet</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn--secondary" onClick={createWallet}>Retry</button>
                  <button type="button" className="link-verb" onClick={useOwnWallet}>Use my own wallet</button>
                </>
              )}
            </div>
          )}
          {wallet.state === "ready" && deploy.state === "idle" && (
            <div className="wallet-box wallet-box--ok">
              <p className="wallet-label">{isWallet(wallet.kp) ? `Your wallet (${wallet.kp.name}), on testnet` : "Demo wallet, testnet only"}</p>
              <p className="wallet-addr">
                <span className="mono">{shortId(wallet.kp.publicKey())}</span>
                {wallet.xlm !== null && <span className="num">{xlm(wallet.xlm)} XLM</span>}
              </p>
              {isWallet(wallet.kp) ? (
                <p className="hint">It becomes this wall’s vendor and asks you to approve each action. <button type="button" className="link-verb" onClick={disconnect}>Disconnect</button></p>
              ) : (
                <button type="button" className="link-verb" onClick={useOwnWallet}>Use my own wallet instead</button>
              )}
            </div>
          )}
          {deploy.state === "sending" && (
            <div className="wallet-box">
              <Progress label="Working" />
              <p className="msg-strong">Deploying your wall…</p>
              {deploy.slow && deploy.hash && (
                <p className="msg-later">Still waiting. <TxLink hash={deploy.hash} /></p>
              )}
            </div>
          )}
          {deploy.state === "done" && (
            <div className="wallet-box wallet-box--done" role="status">
              <p className="msg-big">Wall deployed</p>
              <p className="mono wallet-id">{shortId(deploy.wall)}</p>
              <a className="txlink" href={contractUrl(deploy.wall)} target="_blank" rel="noreferrer">stellar.expert</a>
              <TxLink hash={deploy.hash} />
              <button type="button" className="btn btn--primary btn--big" onClick={() => navigate(`/v/${deploy.wall}`)}>Open your console</button>
            </div>
          )}
          {deploy.state === "error" && (
            <div className="wallet-box" role="alert">
              <p className="msg-strong msg-danger">{deploy.message}</p>
              {deploy.hash && <TxLink hash={deploy.hash} />}
              <button type="button" className="btn btn--secondary" onClick={() => setDeploy({ state: "idle" })}>Retry</button>
            </div>
          )}
        </div>

        <form className="wall-form" onSubmit={createWall} noValidate>
          <fieldset className="wall-fields" disabled={wallet.state !== "ready" || deploy.state === "sending" || deploy.state === "done"}>
            <legend className="sr-only">Your wall</legend>
            <div className="field">
              <label htmlFor="f-name">Wall name</label>
              <input className="input" id="f-name" name="name" maxLength={32} value={name} required
                aria-invalid={!!showErr("name")} aria-describedby="f-name-h" onChange={(e) => setName(e.target.value)} onBlur={() => setTouched(true)} />
              {showErr("name") ? <span className="err" id="f-name-h">{v.errors.name}</span> : <span className="hint" id="f-name-h">Up to 32 characters</span>}
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="f-price">Meal price</label>
                <input className="input num" id="f-price" name="price" inputMode="decimal" value={price}
                  aria-invalid={!!showErr("price")} aria-describedby="f-price-u" onChange={(e) => setPrice(e.target.value)} />
                {showErr("price") ? <span className="err" id="f-price-u">{v.errors.price}</span> : <span className="hint" id="f-price-u">demo dollars</span>}
              </div>
              <div className="field">
                <label htmlFor="f-cap">Daily cap</label>
                <input className="input num" id="f-cap" name="cap" inputMode="numeric" value={cap}
                  aria-invalid={!!showErr("cap")} aria-describedby="f-cap-u" onChange={(e) => setCap(e.target.value)} />
                {showErr("cap") ? <span className="err" id="f-cap-u">{v.errors.cap}</span> : <span className="hint" id="f-cap-u">1–200 a day</span>}
              </div>
            </div>
            <fieldset className="field choice">
              <legend>Tabs expire after</legend>
              <label><input type="radio" name="expiry" value="5m" checked={expiry === "5m"} onChange={() => setExpiry("5m")} /> 5 minutes <span className="tag">demo setting</span></label>
              <label><input type="radio" name="expiry" value="1d" checked={expiry === "1d"} onChange={() => setExpiry("1d")} /> 1 day</label>
              <label><input type="radio" name="expiry" value="60d" checked={expiry === "60d"} onChange={() => setExpiry("60d")} /> 60 days</label>
            </fieldset>
            <button type="submit" className="btn btn--primary btn--big" disabled={!canCreate}>Create wall</button>
          </fieldset>
        </form>
      </main>
    </div>
  );
}
