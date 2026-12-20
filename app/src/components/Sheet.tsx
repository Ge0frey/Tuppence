import { slotLabel, utcDay, whoLine, type SlotView } from "../lib/wall";

interface Props {
  slots: SlotView[];
  className?: string;
  /** Slots become buttons that report a selection. */
  onSelect?: (s: SlotView) => void;
  /** Mark the viewer's own funded slots ("yours"). */
  tags?: boolean;
  /** Show the donor line on funded slots. */
  who?: boolean;
  /** Slots that were just redeemed: their color lifts off. */
  just?: Set<number>;
  label?: string;
  /**
   * The landing's wall: each funding's note (or name) sits on its first waiting
   * square only, and eaten squares stay silent, so the wall never reads as a calendar.
   */
  mosaic?: boolean;
}

/** The wall: 64 square slots in 8 columns, one color per funding. */
export function Sheet({ slots, className = "", onSelect, tags, who = true, just, label, mosaic }: Props) {
  const today = utcDay();
  const firsts = new Set<number>();
  if (mosaic) {
    const seen = new Set<number>();
    for (const s of slots) {
      if (s.status !== "funded" || !s.funding || seen.has(s.funding.id)) continue;
      seen.add(s.funding.id);
      firsts.add(s.n);
    }
  }
  const line = (s: SlotView) => (mosaic ? (firsts.has(s.n) ? s.funding?.note || s.funding?.name || "" : "") : whoLine(s.funding));
  return (
    <div className={`sheet ${className}`} role={onSelect ? "group" : "img"} aria-label={label}>
      {slots.map((s) => {
        const cls = ["slot", `slot--${s.status}`];
        if (s.yours && tags && s.status === "funded") cls.push("slot--yours");
        if (just?.has(s.n)) cls.push("slot--just");
        const inner = (
          <>
            <span className="slot-n num">{s.n}</span>
            {s.status === "funded" && s.yours && tags && <span className="slot-tag">yours</span>}
            {s.status === "funded" && who && line(s) && <span className="slot-who">{line(s)}</span>}
            {s.status === "redeemed" && !mosaic && (
              <span className="slot-day">
                {s.day === today ? (<><span className="slot-day-v">redeemed </span>today</>) : slotLabel(s, today).replace(/^Slot \d+, redeemed on /, "")}
              </span>
            )}
            {s.status === "moved" && <span className="slot-day">moved</span>}
          </>
        );
        const fund = s.status !== "open" && s.fund !== undefined ? String(s.fund) : undefined;
        if (onSelect && s.status !== "open") {
          return (
            <button key={s.n} type="button" className={cls.join(" ")} data-fund={fund} data-slot={s.n} aria-label={slotLabel(s, today)} onClick={() => onSelect(s)}>
              {inner}
            </button>
          );
        }
        return (
          <div key={s.n} className={cls.join(" ")} data-fund={fund} data-slot={s.n} aria-label={onSelect ? slotLabel(s, today) : undefined}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
