import { useCallback } from "react";
import { Link } from "../components/Link";
import { Progress } from "../components/Progress";
import { TopBar } from "../components/TopBar";
import { TxLink } from "../components/TxLink";
import { config } from "../config";
import fleet from "../config/fleet-proof.json";
import seed from "../config/showcase.json";
import usdc from "../config/usdc-wall.json";
import { factoryAt, read, wallAt } from "../lib/chain";
import { contractUrl, shortId } from "../lib/explorer";
import { usePolling } from "../lib/poll";
import { fundColor, readPoster } from "../lib/wall";

const SOURCE = config.sourceUrl;
const showcaseId = config.showcaseWalls[0];
const seeded = seed.wall === showcaseId;

/** Reads every contract the page names; any failure shows the config values as unchecked. */
async function readLive() {
  const factory = factoryAt();
  const [walls, wallHash] = await Promise.all([read(factory.wall_count(), "factory"), read(factory.wall_hash(), "factory")]);
  const wall = showcaseId ? wallAt(showcaseId) : null;
  const [cfg, view, version] = wall
    ? await Promise.all([read(wall.config(), "wall"), read(wall.poster_view({ poster: 1 }), "wall"), read(wall.version(), "wall")])
    : [null, null, null];
  // The fleet upgrade proof runs on a factory of its own; its walls report the version they run now.
  const fleetNow = await Promise.all(fleet.walls.map((w) => read(wallAt(w.id).version(), "wall")));
  const usdcView = config.usdcWall ? await read(wallAt(config.usdcWall).poster_view({ poster: 1 }), "wall") : null;
  return {
    fleetNow,
    usdc: usdcView ? readPoster(usdcView).counts : null,
    walls,
    wallHash: Array.from(wallHash as Uint8Array, (b) => b.toString(16).padStart(2, "0")).join(""),
    showcase: view ? readPoster(view).counts : null,
    showcaseName: cfg?.name ?? seed.name,
    version,
  };
}

const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-8)}`;

/** SC8 Proof: the contracts and showcase transactions behind the demo. */
export function Proof() {
  const load = useCallback(readLive, []);
  const { data, error, loading, refresh } = usePolling(load, 60_000, []);
  const state = data ? "" : error ? " proof--error" : " proof--loading";
  const sourceLink = (path: string, label: string) => (SOURCE ? <a href={`${SOURCE}/${path}`} target="_blank" rel="noreferrer">{label}</a> : <span>{label} <span className="mono">({path})</span></span>);
  const fundOf = (slot: number) => {
    const f = seed.fundings.find((x) => slot >= x.firstSlot && slot < x.firstSlot + x.meals);
    return f ? fundColor(f.id) : 0;
  };

  return (
    <div className="app">
      <TopBar note="Testnet · demo dollars">
        <nav className="topbar-nav" aria-label="Proof">
          <Link href="/">Home</Link>
          {showcaseId && <Link href={`/w/${showcaseId}`}>Showcase</Link>}
        </nav>
      </TopBar>
      <main id="main" className={`proof frame-wide${state}`}>
        <div className="proof-intro">
          <h1 className="proof-h">Proof</h1>
          <p className="proof-lede">The contracts and showcase transactions behind the demo, read live from Stellar testnet. Every ID opens on stellar.expert.</p>
        </div>
        {loading && !data && !error && <div className="proof-loading"><Progress label="Reading testnet" /><p className="muted">Reading testnet…</p></div>}
        {error && !data ? (
          <div className="banner banner--err" role="alert">
            <p><strong>Live values unavailable.</strong> These IDs come from the app’s config and can’t be checked right now.</p>
            <p><button type="button" className="btn btn--secondary btn--small" onClick={refresh}>Retry</button></p>
          </div>
        ) : null}
        {data && <p className="proof-read">Read live from testnet just now: the factory and every wall on this page answered.</p>}

        <section className="proof-sec" aria-labelledby="proof-contracts">
          <h2 id="proof-contracts" className="proof-sec-h">Contracts</h2>
          <dl className="proof-ids">
            <Row term="Wall factory" sub="deploys and lists every wall" id={config.factoryId} live={data && `${data.walls} ${data.walls === 1 ? "wall" : "walls"} deployed`} />
            <Row term="Demo dollars" sub="testnet token, no value" id={config.demoTokenId} live={data && "given out by the demo wallets"} />
            {showcaseId && (
              <Row term="Showcase wall" sub={`${data?.showcaseName ?? seed.name}, fictional`} id={showcaseId} live={data?.showcase && `${data.showcase.funded} funded · ${data.showcase.redeemed} redeemed`} />
            )}
            {config.usdcWall && (
              <div className="proof-row">
                <dt>USDC wall<small>paid in Circle testnet USDC</small></dt>
                <dd><a className="proof-id" href={contractUrl(config.usdcWall)} target="_blank" rel="noreferrer">{shortId(config.usdcWall)} <span className="sr-only">{config.usdcWall}</span></a></dd>
                <dd className="proof-meta">
                  <span className="lv-ok">{data?.usdc ? `${data.usdc.funded} funded · ${data.usdc.redeemed} redeemed` : "…"}{usdc.redemptions[0] && <> · USDC to the vendor: <TxLink hash={usdc.redemptions[0].tx} /></>}</span>
                  <span className="lv-err">live value unavailable</span>
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section className="proof-sec" aria-labelledby="proof-exec">
          <h2 id="proof-exec" className="proof-sec-h">The wall executable</h2>
          <p className="proof-note">Every wall runs the same code through one executable reference owned by the factory, so one upgrade moves the whole fleet.</p>
          <dl className="proof-ids">
            <div className="proof-row">
              <dt>Executable reference</dt>
              <dd><span className="mono">wall</span></dd>
              <dd className="proof-meta"><span className="lv-ok">owned by the factory</span><span className="lv-err">live value unavailable</span></dd>
            </div>
            <div className="proof-row">
              <dt>Wasm hash</dt>
              <dd><span className="mono proof-hash">{data ? short(data.wallHash) : short(config.deployment.wallWasmHash)}</span></dd>
              <dd className="proof-meta">
                <span className="lv-ok">{data ? (data.wallHash === config.deployment.wallWasmHash ? "matches the build the deploy script uploaded" : "differs from the deployed build: the fleet was upgraded") : "…"}</span>
                <span className="lv-err">live value unavailable</span>
              </dd>
            </div>
            <div className="proof-row">
              <dt>Fleet version</dt>
              <dd><span className="mono">{data?.version ?? "…"}</span></dd>
              <dd className="proof-meta"><span className="lv-ok">reported by the showcase wall’s <span className="mono">version()</span></span><span className="lv-err">live value unavailable</span></dd>
            </div>
            <div className="proof-row">
              <dt>Fleet upgrade proof<small>its own factory, so the live fleet is never touched</small></dt>
              <dd><a className="proof-id" href={contractUrl(fleet.factory.id)} target="_blank" rel="noreferrer">{shortId(fleet.factory.id)} <span className="sr-only">{fleet.factory.id}</span></a></dd>
              <dd className="proof-meta">
                <span className="lv-ok">
                  {fleet.walls.length} walls, version {fleet.walls[0].versionBefore} → {fleet.walls[0].versionAfter} in one transaction · <TxLink hash={fleet.upgrade.tx} />
                  {data && <><br />both report {data.fleetNow.join(" and ")} now</>}
                </span>
                <span className="lv-err">live value unavailable · <TxLink hash={fleet.upgrade.tx} /></span>
              </dd>
            </div>
          </dl>
        </section>

        <div className="proof-cols">
          <section className="proof-sec" aria-labelledby="proof-showcase">
            <h2 id="proof-showcase" className="proof-sec-h">Showcase redemptions</h2>
            {seeded ? (
              <>
                <p className="proof-note">The showcase’s {seed.redemptions.length} eaten meals, each a real testnet transaction, made by the Tuppence team. The square is the funding’s color. Its {seed.fundings.length} fundings and their hashes are in docs/proof.md.</p>
                <ol className="proof-hashes proof-hashes--slots">
                  {seed.redemptions.map((r) => (
                    <li key={r.slot} data-fund={fundOf(r.slot)}>
                      <span className="proof-chip" aria-hidden="true" />
                      <span className="num"><span className="sr-only">Slot </span>{r.slot}</span>
                      <TxLink hash={r.tx} label={`tx ${r.tx.slice(0, 4)}…${r.tx.slice(-4)}`} />
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="proof-note">The showcase is being rebuilt on testnet.</p>
            )}
          </section>
          <section className="proof-sec" aria-labelledby="proof-real">
            <h2 id="proof-real" className="proof-sec-h">What’s real</h2>
            <table className="rs">
              <thead><tr><th scope="col">Part</th><th scope="col">Status</th><th scope="col">On screen</th></tr></thead>
              <tbody>
                <tr><th scope="row">Wall contracts, factory, funding, redemption, cap</th><td>Real</td><td>testnet; IDs above</td></tr>
                <tr><th scope="row">Money</th><td>Real</td><td>a testnet token with no value, labeled “demo dollars” on every amount; the USDC wall uses Circle’s testnet USDC, also without value, labeled “testnet USDC”</td></tr>
                <tr><th scope="row">Donor and vendor wallets</th><td>Real</td><td>“Demo wallet, testnet only”</td></tr>
                <tr><th scope="row">Poster and tabs</th><td>Real</td><td>a real PDF; the scanner reads its QR codes</td></tr>
                <tr><th scope="row">Showcase history</th><td>Real, made by the Tuppence team</td><td>“made by the Tuppence team”; testnet transactions from the team’s script</td></tr>
                <tr><th scope="row">Expiry clock</th><td>Real</td><td>“5 minutes, demo setting” when a wall is started</td></tr>
              </tbody>
            </table>
            <p className="proof-tests">
              {sourceLink("contracts/wall/src/test.rs", "Contract tests: wall")}
              {sourceLink("contracts/wall_factory/src/test.rs", "Contract tests: wall_factory")}
              {sourceLink("scripts/deploy-testnet.ts", "Deploy and showcase script")}
              {sourceLink("docs/proof.md", "Every showcase hash")}
              {sourceLink("docs/fleet-proof.md", "Fleet upgrade proof")}
              {sourceLink("docs/usdc-wall.md", "USDC wall transactions")}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}

function Row({ term, sub, id, live }: { term: string; sub: string; id: string; live: string | null | undefined | false }) {
  return (
    <div className="proof-row">
      <dt>{term}<small>{sub}</small></dt>
      <dd><a className="proof-id" href={contractUrl(id)} target="_blank" rel="noreferrer">{shortId(id)} <span className="sr-only">{id}</span></a></dd>
      <dd className="proof-meta"><span className="lv-ok">{live || "…"}</span><span className="lv-err">live value unavailable</span></dd>
    </div>
  );
}
