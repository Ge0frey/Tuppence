import type { ReactNode } from "react";
import { Link } from "./Link";

export function TopBar({ phone, note, children }: { phone?: boolean; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className={phone ? "topbar topbar--phone" : "topbar"}>
      <Link className="wordmark" href="/">Tuppence</Link>
      {children}
      {note !== undefined && <span className="topbar-note">{note}</span>}
    </header>
  );
}
