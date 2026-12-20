import { useMemo, useState } from "react";
import { Link } from "../components/Link";
import { Progress } from "../components/Progress";
import { Qr } from "../components/Qr";
import { TopBar } from "../components/TopBar";
import { config } from "../config";
import { shortId } from "../lib/explorer";
import { LINE, posterFileName, printableTabs, type Paper } from "../lib/poster";
import { tabCode, tabUrl } from "../lib/tabcode";
import { readPoster, shorten, whoLine, type SlotView } from "../lib/wall";
import { useWall, WallMissing } from "../lib/useWall";
import { navigate } from "../router";

const hiddenKey = (wall: string) => `tuppence.hiddenNotes.${wall}`;
function loadHidden(wall: string): Set<number> {
  try {
    return new Set(JSON.parse(localStorage.getItem(hiddenKey(wall)) ?? "[]"));
  } catch {
    return new Set();
  }
}

type Build = { state: "idle" } | { state: "building" } | { state: "done"; file: string } | { state: "error" };

/** SC5 Poster: preview and download the printable PDF. */
export function Poster({ wall, poster: posterN }: { wall: string; poster: number }) {
  const { data, error, loading } = useWall(wall, { ms: 8_000 });
  const [paper, setPaper] = useState<Paper>("a3");
  const [hidden, setHidden] = useState<Set<number>>(() => loadHidden(wall));
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const cfg = data?.cfg;
  const view = data?.posters[posterN - 1];
  const poster = useMemo(() => (view ? readPoster(view) : null), [view]);
  const printable = poster ? printableTabs(poster.slots) : 0;
  const notes = useMemo(() => {
    if (!view) return [];
    const waiting = new Set(poster?.slots.filter((s) => s.status === "funded").map((s) => s.funding?.id));
    return view.fundings.filter((f) => f.note && !f.community && waiting.has(f.id));
  }, [view, poster]);

  function toggle(id: number) {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHidden(next);
    localStorage.setItem(hiddenKey(wall), JSON.stringify([...next]));
  }

  async function download() {
    if (!cfg || !poster) return;
    setBuild({ state: "building" });
    try {
      const { buildPosterPdf, loadPdfFonts } = await import("../lib/pdf");
      const fonts = await loadPdfFonts();
      const doc = await buildPosterPdf(
        { wallId: wall, wallName: cfg.name, posterId: posterN, slots: poster.slots, baseUrl: config.publicBaseUrl, printedAt: new Date(), hiddenNotes: hidden, paper },
        fonts,
      );
      const file = posterFileName(cfg.name, posterN);
      doc.save(file);
      setBuild({ state: "done", file });
    } catch {
      setBuild({ state: "error" });
    }
  }

  if (error instanceof WallMissing || (cfg && (posterN < 1 || posterN > cfg.poster_count))) {
    return (
      <div className="app">
        <TopBar note="Poster" />
        <main id="main" className="phone-page phone-body" role="alert">
          <h1 className="phone-title">{error instanceof WallMissing ? "This wall doesn’t exist on testnet." : "That poster doesn’t exist on this wall."}</h1>
          <Link className="btn btn--primary" href={error instanceof WallMissing ? "/" : `/w/${wall}`}>{error instanceof WallMissing ? "Home" : "Open the donor view"}</Link>
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <TopBar note="Poster">
        <span className="topbar-wall">{cfg?.name}</span>
      </TopBar>
      <main id="main" className="poster-layout frame-wide">
        <div className="poster-preview">
          <div className={`paper paper--preview${printable === 0 ? " paper--empty" : ""}`} aria-label={`Preview of poster ${posterN}: ${printable} tabs`} role="img">
            <div className="paper-head">
              <div>
                <p className="paper-wall">{cfg?.name ?? "…"}</p>
                <p className="paper-line">{LINE}</p>
              </div>
              <div className="paper-fund"><Qr className="paper-fund-qr" text={`${config.publicBaseUrl.replace(/\/+$/, "")}/w/${wall}`} />Fund a meal</div>
            </div>
            <PaperSheet wall={wall} posterId={posterN} slots={poster?.slots ?? []} hidden={hidden} />
            <p className="paper-foot">Poster {posterN} · printed {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} · {shortId(wall)} · Testnet demo</p>
          </div>
        </div>
        <div className="poster-controls">
          <h1 className="poster-h">Poster {posterN}</h1>
          {cfg && cfg.poster_count > 1 && (
            <label className="field">
              <span className="field-label">Poster</span>
              <select className="input input--small" value={posterN} onChange={(e) => navigate(`/w/${wall}/poster/${e.target.value}`, { replace: true })}>
                {Array.from({ length: cfg.poster_count }, (_, i) => <option key={i} value={i + 1}>Poster {i + 1}</option>)}
              </select>
            </label>
          )}
          <p className="print-count"><span className="print-fig"><span className="num">{printable}</span></span> <span>{printable === 1 ? "tab will print" : "tabs will print"}</span></p>
          <fieldset className="field choice">
            <legend>Paper</legend>
            <label><input type="radio" name="paper" checked={paper === "a3"} onChange={() => setPaper("a3")} /> One A3 or tabloid sheet</label>
            <label><input type="radio" name="paper" checked={paper === "a4x2"} onChange={() => setPaper("a4x2")} /> Two A4 or Letter sheets of 32</label>
          </fieldset>
          {notes.length > 0 && (
            <fieldset className="field choice">
              <legend>Notes on this print</legend>
              {notes.map((f) => (
                <label key={f.id}><input type="checkbox" checked={!hidden.has(f.id)} onChange={() => toggle(f.id)} /> {f.name ? `${f.name}: ` : ""}“{f.note}”</label>
              ))}
              <span className="hint">Untick to leave a note off this print. Remembered in this browser.</span>
            </fieldset>
          )}
          <p className="reprint">Reprinting? Torn-off tabs not yet redeemed print again; the first redemption wins.</p>
          <button type="button" className="btn btn--primary btn--big" onClick={download} disabled={!poster || printable === 0 || build.state === "building"}>Download PDF</button>
          {loading && !data && <div className="poster-msg"><Progress label="Reading the wall" /><p>Reading the wall…</p></div>}
          {build.state === "building" && <div className="poster-msg"><Progress label="Building the PDF" /><p>Building PDF…</p></div>}
          {poster && printable === 0 && (
            <div className="poster-msg"><p className="msg-strong">Nothing to print yet. Fund a meal first</p><Link className="link-verb" href={`/w/${wall}`}>Open the donor view</Link></div>
          )}
          {build.state === "done" && (
            <div className="poster-msg poster-msg--ok" role="status"><p className="msg-strong">Downloaded {build.file}</p><p>Take the old poster down. Torn-off tabs not yet redeemed print again; the first redemption wins.</p></div>
          )}
          {build.state === "error" && (
            <div className="poster-msg" role="alert"><p className="msg-strong msg-danger">Couldn’t build the PDF.</p><button type="button" className="btn btn--secondary btn--small" onClick={download}>Retry</button></div>
          )}
        </div>
      </main>
    </div>
  );
}

/** The poster's grid as printed: tabs, blanks and open spaces, in black on white. */
function PaperSheet({ wall, posterId, slots, hidden }: { wall: string; posterId: number; slots: SlotView[]; hidden: Set<number> }) {
  const cells = slots.length ? slots : Array.from({ length: 64 }, (_, i) => ({ n: i + 1, status: "open" as const, yours: false }));
  return (
    <div className="sheet paper-grid">
      {cells.map((s) => {
        const tab = { wall, poster: posterId, slot: s.n };
        const f = "funding" in s ? s.funding : undefined;
        const who = f ? (hidden.has(f.id) ? f.name : whoLine(f)) : "";
        return (
          <div key={s.n} className={`slot slot--${s.status}`} data-slot={s.n}>
            {s.status === "funded" && (
              <>
                <span className="slot-n num">{s.n}</span>
                <Qr className="slot-qr" text={tabUrl(config.publicBaseUrl, tab)} />
                <span className="slot-code">{tabCode(tab)}</span>
                {who && <span className="slot-who">{shorten(who, 36)}</span>}
              </>
            )}
            {s.status === "open" && (
              <>
                <span className="slot-n num">{s.n}</span>
                <span className="slot-open">open for a donor</span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
