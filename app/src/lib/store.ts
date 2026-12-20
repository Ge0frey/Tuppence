// What this browser remembers besides keys: the walls it created.
export interface MyWall {
  id: string;
  name: string;
  at: number;
}

const WALLS = "tuppence.walls";

export function myWalls(): MyWall[] {
  try {
    return JSON.parse(localStorage.getItem(WALLS) ?? "[]");
  } catch {
    return [];
  }
}

export function rememberWall(w: MyWall): void {
  const rest = myWalls().filter((x) => x.id !== w.id);
  localStorage.setItem(WALLS, JSON.stringify([w, ...rest].slice(0, 20)));
}

/** The last redemption made in this tab, for the console's confirmation banner. */
export interface LastRedemption {
  poster: number;
  slot: number;
  price: string;
  hash: string;
  at: number;
}

const lastKey = (wall: string) => `tuppence.lastRedemption.${wall}`;

export function saveLastRedemption(wall: string, r: LastRedemption) {
  sessionStorage.setItem(lastKey(wall), JSON.stringify(r));
}

/** The last redemption, if it happened in the past 10 minutes. */
export function lastRedemption(wall: string): LastRedemption | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(lastKey(wall)) ?? "null") as LastRedemption | null;
    return r && Date.now() - r.at < 600_000 ? r : null;
  } catch {
    return null;
  }
}
