import { useEffect, useState } from "react";
import type { rpc } from "@stellar/stellar-sdk";
import { confirm, TxFailed } from "../lib/chain";
import { clearPending, loadPending, type Pending } from "../lib/pending";
import { TxLink } from "./TxLink";

type State = { s: "waiting"; slow?: boolean } | { s: "ok" } | { s: "failed"; message: string };

/**
 * After a reload mid-transaction: the transaction this page sent before reloading,
 * followed to its result on the ledger. Renders nothing when there is none.
 */
export function PendingTx({ onConfirmed }: { onConfirmed?: (p: Pending, r: rpc.Api.GetSuccessfulTransactionResponse) => void }) {
  const [p] = useState(() => loadPending(location.pathname));
  const [state, setState] = useState<State>({ s: "waiting" });

  useEffect(() => {
    if (!p) return;
    let live = true;
    confirm(p.hash, { onSlow: () => live && setState({ s: "waiting", slow: true }) })
      .then((r) => {
        if (!live) return;
        setState({ s: "ok" });
        onConfirmed?.(p, r);
      })
      .catch((e) => live && setState({ s: "failed", message: e instanceof TxFailed ? e.message : "Couldn’t check it on testnet." }))
      .finally(() => clearPending(p.hash));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p]);

  if (!p) return null;
  return (
    <div className={`pending-tx${state.s === "ok" ? " pending-tx--ok" : ""}${state.s === "failed" ? " pending-tx--err" : ""}`} role="status" aria-live="polite">
      {state.s === "waiting" && (
        <p>
          <strong>{p.label} was sent before the page reloaded.</strong> Waiting for the ledger{state.slow ? ": still waiting." : "…"} <TxLink hash={p.hash} />
        </p>
      )}
      {state.s === "ok" && (
        <p>
          <strong>{p.label}: confirmed.</strong> <TxLink hash={p.hash} />
        </p>
      )}
      {state.s === "failed" && (
        <p>
          <strong>{p.label}: {state.message}</strong> <TxLink hash={p.hash} />
        </p>
      )}
    </div>
  );
}
