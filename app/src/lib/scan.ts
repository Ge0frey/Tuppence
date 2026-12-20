// What a scan means before anything touches the network: a QR read or a typed
// code either names a slot on this wall, or is refused here with the reason.
import { shortId } from "./explorer";
import { parseTabUrl, parseTypedCode, type TabRef } from "./tabcode";

export const CHECK_LINE = "Check the code: the last letter doesn’t match";
export const NOT_A_TAB = "That QR isn’t a Tuppence tab. Point at a tab, or type its code.";
export const TYPE_HINT = "Type the code printed under the QR, like 1-2-K.";

export type ScanRead =
  | { kind: "tab"; tab: TabRef }
  | { kind: "fix"; message: string } // stay on the camera, show the message
  | { kind: "refuse"; word: string; line: string }; // a "Don’t serve." verdict

/** A camera read. `names` maps wall IDs this browser knows to their names. */
export function readQr(wall: string, raw: string, names: Record<string, string> = {}): ScanRead {
  const r = parseTabUrl(wall, raw);
  if (r.ok) return { kind: "tab", tab: r.tab };
  if (r.reason === "other-wall") {
    const other = names[r.wall] ? `${names[r.wall]} (${shortId(r.wall)})` : shortId(r.wall);
    return { kind: "refuse", word: "Don’t serve.", line: `This tab is for another wall, ${other}. Don’t serve from this tab.` };
  }
  return { kind: "fix", message: r.reason === "check" ? CHECK_LINE : NOT_A_TAB };
}

/** A typed `poster-slot-check` code. */
export function readTyped(wall: string, code: string): ScanRead {
  const r = parseTypedCode(wall, code);
  if (r.ok) return { kind: "tab", tab: r.tab };
  return { kind: "fix", message: r.reason === "check" ? CHECK_LINE : TYPE_HINT };
}
