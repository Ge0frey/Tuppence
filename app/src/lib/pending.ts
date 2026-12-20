// A sent transaction whose result this tab hasn't seen yet, kept in session storage so
// a reload mid-transaction can pick it up again instead of leaving the person guessing.
export interface Pending {
  hash: string;
  /** What was sent, as the screen said it: "Funding 3 meals". */
  label: string;
  /** The page it was sent from; only that page resumes it. */
  path: string;
  at: number;
  /** For a new wall, its name, so the resumed page can open its console. */
  wallName?: string;
}

const KEY = "tuppence.pending";
const MAX_AGE_MS = 10 * 60_000;

export function savePending(p: Pending): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode without storage: nothing to resume */
  }
}

export function clearPending(hash: string): void {
  try {
    if (loadPending()?.hash === hash) sessionStorage.removeItem(KEY);
  } catch {
    /* as above */
  }
}

/** The pending transaction sent from `path`, if one is recent enough to still matter. */
export function loadPending(path?: string): Pending | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Pending | null;
    if (!p?.hash || Date.now() - p.at > MAX_AGE_MS) return null;
    return path === undefined || p.path === path ? p : null;
  } catch {
    return null;
  }
}
