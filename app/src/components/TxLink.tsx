import type { TxRef } from "../lib/events";
import { contractUrl, txUrl } from "../lib/explorer";

export const shortHash = (h: string) => `${h.slice(0, 4)}…${h.slice(-4)}`;

/** A real testnet transaction, opened on stellar.expert. */
export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a className="txlink" href={txUrl(hash)} target="_blank" rel="noreferrer">
      {label ?? `tx ${shortHash(hash)}`}
    </a>
  );
}

/** A transaction found in the wall's events: its link, a pointer to the wall's history once the RPC no longer keeps it, or a quiet wait. */
export function TxRefLink({ txRef, wall }: { txRef: TxRef | null; wall: string }) {
  if (!txRef) return <span className="txlink-wait">finding tx…</span>;
  if ("hash" in txRef) return <TxLink hash={txRef.hash} />;
  if ("expired" in txRef) {
    return (
      <a className="txlink" href={contractUrl(wall)} target="_blank" rel="noreferrer">
        older than 7 days: wall history
      </a>
    );
  }
  return null;
}
