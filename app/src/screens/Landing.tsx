import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "../components/Link";
import { Logo } from "../components/Logo";
import { Progress } from "../components/Progress";
import { Sheet } from "../components/Sheet";
import { WallStrip } from "../components/WallStrip";
import { useShowcase } from "../lib/useShowcase";
import { WallMissing } from "../lib/useWall";
import { latestWalls, type ListedWall } from "../lib/walls";
import { Qr } from "../components/Qr";
import { config } from "../config";
import { tabCode, tabUrl } from "../lib/tabcode";
import { SHOWCASE_HERO } from "../lib/showcase";

/** SC1 Home: one tab fills the screen, then the wall. */
export function Landing() {
  const showcase = config.showcaseWalls[0];
  const heroTab = showcase ? { wall: showcase, poster: SHOWCASE_HERO.poster, slot: SHOWCASE_HERO.slot } : null;
  const heroUrl = heroTab ? tabUrl(config.publicBaseUrl, heroTab) : null;
  const heroCode = heroTab ? tabCode(heroTab) : null;
  const show = useShowcase();
  const sc = show.data;
  const sec = useRef<HTMLElement>(null);
  const zoom = useRef<HTMLDivElement>(null);
  useZoomOut(sec, zoom, !!sc);

  return (
    <div className="b">
      <a className="skip" href="#main">Skip to content</a>
      <header className="b-nav">
        <Link className="b-wordmark" href="/"><Logo variant="notice" /></Link>
        <Link className="b-nav-link" href="/proof">Proof</Link>
      </header>
      <main id="main">
        <section className="b-hero" aria-labelledby="h1">
          <div className="b-tab" data-fund={SHOWCASE_HERO.fund}>
            <p className="b-tab-note">{SHOWCASE_HERO.note}</p>
            <p className="b-tab-who">{SHOWCASE_HERO.name}</p>
            <div className="b-tab-id">
              {heroUrl && <Qr className="b-tab-qr" text={heroUrl} />}
              <p>
                {heroCode && <><span className="mono">{heroCode}</span><br /></>}
                Slot {SHOWCASE_HERO.slot} of the showcase wall<br />
                {SHOWCASE_HERO.price} demo dollars
              </p>
            </div>
          </div>
          <div className="b-hero-strip">
            <div>
              <h1 id="h1" className="b-h1">Leave a meal and a note on a counter anywhere.</h1>
              <p className="b-lede">Prepaid meals as paper tabs; the vendor’s scan redeems them on Stellar.</p>
            </div>
            <div className="b-hero-actions">
              <Link className="btn btn--primary" href="/new">Start a demo wall</Link>
              {sc && (
                <Link className="b-showlink" href={`/w/${sc.id}`}>
                  <WallStrip slots={sc.poster.slots} className="b-showlink-strip" />
                  <span>See the showcase wall <span className="muted">· {sc.poster.counts.redeemed} of {sc.poster.counts.funded} eaten</span></span>
                </Link>
              )}
            </div>
          </div>
        </section>

        {showcase && (
          <section className="b-wall-sec" aria-labelledby="wall-h" ref={sec}>
            <div className="b-wall-sticky">
              <div className="b-zoom-frame">
                <div className="b-zoom" ref={zoom}>
                  {sc ? (
                    <Sheet slots={sc.poster.slots} className="b-sheet b-sheet--mosaic" mosaic label="The showcase wall: 64 squares, one color per funding, gaps where meals were eaten." />
                  ) : (
                    <div className="sheet b-sheet b-sheet--mosaic" aria-hidden="true">{Array.from({ length: 64 }, (_, i) => <div key={i} className="slot slot--open skel" />)}</div>
                  )}
                </div>
              </div>
              <div className="b-wall-notes">
                <h2 id="wall-h" className="b-h2">Each square is one meal someone paid for.</h2>
                <ul className="b-keys">
                  <li><span className="b-key b-key--fund" data-fund="2" aria-hidden="true" />One color per funding, so a donor’s meals stay together.</li>
                  <li><span className="b-key b-key--gap" aria-hidden="true" />A gap is a meal eaten. Your own view shows the day; the person never shows.</li>
                  <li><span className="b-key b-key--yours" data-fund="0" aria-hidden="true" />Your squares are ringed on your own screen.</li>
                </ul>
                {sc && <p className="b-wall-meta">{sc.name} · {sc.poster.counts.redeemed} of {sc.poster.counts.funded} eaten · made by the Tuppence team on testnet</p>}
                {!sc && show.error instanceof WallMissing && <p className="b-wall-meta" role="status">The showcase is being rebuilt on testnet.</p>}
                {!sc && !!show.error && !(show.error instanceof WallMissing) && (
                  <p className="b-wall-meta" role="alert">Can’t reach Stellar testnet. <button type="button" className="btn btn--secondary btn--small" onClick={show.refresh}>Retry</button></p>
                )}
                {!sc && !show.error && <p className="b-wall-meta">Reading the showcase wall…</p>}
              </div>
            </div>
          </section>
        )}

        <section className="b-life" aria-labelledby="life-h">
          <h2 id="life-h" className="b-h2 b-life-h">The life of {SHOWCASE_HERO.name}’s tab</h2>
          <ol className="b-life-row">
            <li className="b-life-step">
              <div className="b-life-sq b-life-sq--fund" data-fund={SHOWCASE_HERO.fund}><span className="b-life-note">{SHOWCASE_HERO.note}</span></div>
              <h3>Funded</h3>
              <p>{SHOWCASE_HERO.name} signs once from Lisbon. Three meals, 15 demo dollars.</p>
            </li>
            <li className="b-life-step">
              <div className="b-life-sq b-life-sq--paper">{heroUrl && <Qr className="b-life-qr" text={heroUrl} />}{heroCode && <span className="mono">{heroCode}</span>}</div>
              <h3>Printed</h3>
              <p>The counter’s poster gets a tab: QR, typed code, her note.</p>
            </li>
            <li className="b-life-step">
              <div className="b-life-sq b-life-sq--torn">{heroUrl && <Qr className="b-life-qr" text={heroUrl} />}{heroCode && <span className="mono">{heroCode}</span>}</div>
              <h3>Torn off</h3>
              <p>Someone takes it to the counter. Paper only.</p>
            </li>
            <li className="b-life-step">
              <div className="b-life-sq b-life-sq--serve" data-fund={SHOWCASE_HERO.fund}><span>Serve the meal.</span></div>
              <h3>Scanned</h3>
              <p>The vendor’s scan pays them {SHOWCASE_HERO.price} demo dollars.</p>
            </li>
            <li className="b-life-step">
              <div className="b-life-sq b-life-sq--gone"><span>redeemed today</span></div>
              <h3>Gone</h3>
              <p>Her square lifts off her wall. A copy of the tab is refused.</p>
            </li>
          </ol>
        </section>

        <section className="b-pays" aria-labelledby="pays-h">
          <h2 id="pays-h" className="b-pays-h">Every tab pays once.</h2>
          <div className="b-pays-cols">
            <p>The poster is the wallet and the ledger is the wall. Only the vendor, or a scanner they paired, can redeem, never past the daily cap, and always to the vendor’s own address.</p>
            <p>Nobody eating needs a phone, an ID or an account, and nothing about them is ever recorded.</p>
          </div>
        </section>

        <section className="b-walls" aria-labelledby="walls-h">
          <h2 id="walls-h" className="b-h2">Walls on testnet</h2>
          <LatestWalls />
        </section>
      </main>
      <footer className="b-foot">
        <p className="b-foot-line">One square, one meal, paid in advance and redeemed once.</p>
        <p className="b-foot-small">Stellar testnet: demo dollars have no value · Built for Stellar Hacks: Full Orbit · MIT · <Link href="/proof">Proof</Link></p>
      </footer>
    </div>
  );
}

type Walls = { state: "loading"; slow: boolean } | { state: "ok"; walls: ListedWall[] } | { state: "error" };

/** The showcase walls, then the factory’s newest. */
function LatestWalls() {
  const [walls, setWalls] = useState<Walls>({ state: "loading", slow: false });
  const load = useCallback(() => {
    setWalls({ state: "loading", slow: false });
    const slow = setTimeout(() => setWalls((w) => (w.state === "loading" ? { state: "loading", slow: true } : w)), 10_000);
    latestWalls()
      .then((list) => setWalls({ state: "ok", walls: list }))
      .catch(() => setWalls({ state: "error" }))
      .finally(() => clearTimeout(slow));
  }, []);
  useEffect(load, [load]);

  if (walls.state === "loading") {
    return (
      <div className="home-body--msg b-wall-list">
        <Progress label="Reading walls from the factory" />
        <p>Reading walls from the factory…</p>
        {walls.slow && <p className="msg-later"><strong>Can’t reach Stellar testnet.</strong> <button type="button" className="btn btn--secondary btn--small" onClick={load}>Retry</button> Start a demo wall still works.</p>}
      </div>
    );
  }
  if (walls.state === "error") {
    return (
      <div className="home-body--msg b-wall-list" role="alert">
        <p className="msg-big msg-danger">Can’t reach Stellar testnet.</p>
        <p>The wall list comes straight from the factory contract. Check the connection, or switch the RPC address in the app config.</p>
        <button type="button" className="btn btn--secondary" onClick={load}>Retry</button>
      </div>
    );
  }
  if (walls.walls.length === 0) {
    return (
      <div className="home-body--msg b-wall-list">
        <p className="msg-big">No walls yet. Start the first one.</p>
        <Link className="btn btn--primary" href="/new">Start a demo wall</Link>
      </div>
    );
  }
  return (
    <ol className="b-wall-list">
      {walls.walls.map(({ address, cfg, poster }) => (
        <li key={address} className="b-wall">
          <div>
            <h3 className="b-wall-name"><Link href={`/w/${address}`}>{cfg.name}</Link></h3>
            {config.showcaseWalls.includes(address) && <p className="b-wall-tag">Showcase · made by the Tuppence team</p>}
            {address === config.usdcWall && <p className="b-wall-tag">Paid in testnet USDC · made by the Tuppence team</p>}
          </div>
          <WallStrip slots={poster.slots} className="b-wall-strip" />
          <p className="b-wall-count num">{poster.counts.redeemed}<small>of {poster.counts.funded} meals eaten</small></p>
        </li>
      ))}
    </ol>
  );
}

/** The pinned zoom-out from one tab to the whole wall, driven by scroll on wide screens. */
function useZoomOut(sec: RefObject<HTMLElement | null>, zoom: RefObject<HTMLDivElement | null>, ready: boolean) {
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 960px)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let queued = false;
    const update = () => {
      queued = false;
      const z = zoom.current;
      const s = sec.current;
      if (!z || !s) return;
      if (!wide.matches || still.matches) {
        z.style.removeProperty("--z");
        return;
      }
      const r = s.getBoundingClientRect();
      const range = r.height - window.innerHeight;
      const p = range > 0 ? Math.min(1, Math.max(0, -r.top / range)) : 1;
      const e = 1 - Math.pow(1 - Math.min(1, p / 0.75), 3);
      z.style.setProperty("--z", (8 - 7 * e).toFixed(3));
    };
    const onScroll = () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", update);
    };
  }, [sec, zoom, ready]);
}
