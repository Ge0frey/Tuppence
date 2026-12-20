// The landing's wall list: the seeded walls first, so other people's new walls never
// push them off, then the factory's newest walls, each with its latest poster.
import { config } from "../config";
import { factoryAt, read, wallAt } from "./chain";
import { readPoster, type PosterState } from "./wall";
import type { WallConfig } from "../contracts/wall";

export interface ListedWall {
  address: string;
  cfg: WallConfig;
  poster: PosterState;
}

async function listed(address: string): Promise<ListedWall | null> {
  try {
    const cfg = await read(wallAt(address).config(), "wall");
    const view = await read(wallAt(address).poster_view({ poster: cfg.poster_count }), "wall");
    return { address, cfg, poster: readPoster(view) };
  } catch {
    return null;
  }
}

export async function latestWalls(limit = 6): Promise<ListedWall[]> {
  const pinned = [...config.showcaseWalls, ...(config.usdcWall ? [config.usdcWall] : [])];
  const count = await read(factoryAt().wall_count(), "factory");
  const want = limit + pinned.length;
  const entries = count === 0 ? [] : await read(factoryAt().walls({ start: Math.max(1, count - want + 1), limit: want }), "factory");
  const newest = entries
    .reverse()
    .map((e) => e.address)
    .filter((a) => !pinned.includes(a))
    .slice(0, limit);
  const rows = await Promise.all([...pinned, ...newest].map(listed));
  return rows.filter((r): r is ListedWall => r !== null);
}
