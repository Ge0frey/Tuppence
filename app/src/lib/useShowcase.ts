// The showcase wall's first poster, read once for the landing (and every minute after).
import { useCallback } from "react";
import { config } from "../config";
import { read, wallAt } from "./chain";
import { usePolling } from "./poll";
import { WallMissing } from "./useWall";
import { readPoster } from "./wall";

export function useShowcase() {
  const id = config.showcaseWalls[0];
  const load = useCallback(async () => {
    if (!id) return null;
    try {
      const [cfg, view] = await Promise.all([read(wallAt(id).config(), "wall"), read(wallAt(id).poster_view({ poster: 1 }), "wall")]);
      return { id, name: cfg.name, poster: readPoster(view) };
    } catch (e) {
      if (/Error\(Storage, MissingValue\)/.test(String((e as Error)?.message ?? e))) throw new WallMissing();
      throw e;
    }
  }, [id]);
  return usePolling(load, 60_000, [id]);
}
