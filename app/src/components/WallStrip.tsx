import type { SlotView } from "../lib/wall";

/** A wall as one row of 64 marks: color for a waiting meal, a gap for an eaten one. */
export function WallStrip({ slots, className }: { slots: SlotView[]; className: string }) {
  return (
    <div className={className} aria-hidden="true">
      {slots.map((s) => (
        <span key={s.n} data-fund={s.status === "funded" ? s.fund : undefined} className={s.status === "open" ? "is-open" : s.status === "funded" ? undefined : "is-gap"} />
      ))}
    </div>
  );
}
