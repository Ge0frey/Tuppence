import { useCallback } from "react";
import { Link } from "../components/Link";
import { Progress } from "../components/Progress";
import { TopBar } from "../components/TopBar";
import { read, wallAt } from "../lib/chain";
import { ContractError, WALL } from "../lib/errors";
import { loadScanner, vendorSigner } from "../lib/keys";
import { usePolling } from "../lib/poll";
import { checkChar, tabCode } from "../lib/tabcode";
import { fromUnits, unitOf } from "../lib/units";
import { WallMissing } from "../lib/useWall";
import { dayLabel, readPoster, utcDay } from "../lib/wall";

class TabMissing extends Error {}

/**
 * SC9 Tab info (F15): what any phone camera opens from a tab's QR. It explains the
 * tab and shows its status; it never redeems. Only the vendor's scanner does.
 */
export function TabInfo({ wall, poster, slot, check }: { wall: string; poster: number; slot: number; check: string }) {
  const load = useCallback(async () => {
    if (slot < 1 || slot > 64 || check.toUpperCase() !== checkChar(wall, poster, slot)) throw new TabMissing();
    try {
      const [cfg, view] = await Promise.all([read(wallAt(wall).config(), "wall"), read(wallAt(wall).poster_view({ poster }), "wall")]);
      return { cfg, slot: readPoster(view).slots[slot - 1], price: view.poster.price };
    } catch (e) {
      if (e instanceof ContractError && e.code === WALL.BadPoster) throw new TabMissing();
      if (/Error\(Storage, MissingValue\)/.test(String((e as Error)?.message ?? e))) throw new WallMissing();
      throw e;
    }
  }, [wall, poster, slot, check]);
  const { data, error, refresh } = usePolling(load, 15_000, [wall, poster, slot, check]);
  const missing = error instanceof TabMissing || error instanceof WallMissing;
  const canRedeem = !!data && (!!vendorSigner(data.cfg.vendor) || data.cfg.scanners.includes(loadScanner(wall)?.publicKey() ?? ""));
  const today = utcDay();
  const s = data?.slot;
  const status = !s
    ? ""
    : s.status === "funded"
      ? "Funded, not redeemed"
      : s.status === "redeemed"
        ? `Already used ${s.day === today ? "today" : `on ${dayLabel(s.day ?? 0, today)}`}`
        : s.status === "moved"
          ? "Expired: its value moved to community tabs"
          : "This slot isn’t funded";

  return (
    <div className="app">
      <TopBar phone note="Tab" />
      <main id="main" className="phone-page phone-body">
        {!data && !error && <div className="wallet-box"><Progress label="Reading the tab" /><p className="msg-strong">Reading the tab…</p></div>}
        {missing && (
          <div className="wallet-box wallet-box--err" role="alert">
            <p className="msg-strong msg-danger">Tab not found on testnet</p>
            <p>Hand it to the vendor; their scanner can check the code printed under the QR.</p>
          </div>
        )}
        {!!error && !missing && !data && (
          <div className="wallet-box wallet-box--err" role="alert">
            <p className="msg-strong msg-danger">Can’t reach Stellar testnet.</p>
            <button type="button" className="btn btn--secondary" onClick={refresh}>Retry</button>
          </div>
        )}
        {data && s && (
          <div className="tabcard-wrap">
            {s.status === "funded" && <h1 className="phone-title">A prepaid meal. Hand this tab to the vendor.</h1>}
            <article className={`tabcard${s.status === "funded" ? "" : " tabcard--spent"}`} aria-label="This tab" data-fund={s.status === "funded" ? s.fund : undefined}>
              <p className="tabcard-wall">{data.cfg.name}</p>
              <p className="tabcard-slot"><span className="tabcard-n num">{slot}</span><span>Poster {poster} · slot {slot} · <span className="mono">{tabCode({ wall, poster, slot })}</span></span></p>
              <p className="tabcard-status">{status}</p>
              {s.status === "funded" && <p className="tabcard-price"><span className="num">{fromUnits(data.price)}</span> {unitOf(data.cfg.token)}</p>}
              {s.status === "funded" && (s.funding?.note || s.funding?.name) && (
                <blockquote className="tabcard-note">
                  {s.funding?.note && <p>{s.funding.note}</p>}
                  {s.funding?.name && <footer>{s.funding.name}</footer>}
                </blockquote>
              )}
            </article>
            {s.status !== "funded" && <p>Don’t serve from this tab. Other tabs on the poster may still be good.</p>}
            {canRedeem && s.status === "funded" && <Link className="btn btn--primary btn--big" href={`/v/${wall}/scan`}>Redeem it in the scanner</Link>}
            <p className="hint">A donor paid for this meal on Stellar testnet. Nothing about who eats it is recorded. Only the vendor’s scanner can redeem it, once.</p>
          </div>
        )}
      </main>
    </div>
  );
}
