// A small router over the History API. Routes:
//   /                         home (the landing)
//   /new                      start a wall
//   /v/:wall                  vendor console      /v/:wall/scan       scanner
//   /w/:wall                  donor view
//   /w/:wall/poster/:n        poster              /t/:wall/:poster/:slot?c=  tab info
//   /proof                    proof               /pair#…             scanner pairing
import { useSyncExternalStore } from "react";

export type Route =
  | { name: "home" }
  | { name: "new" }
  | { name: "console"; wall: string }
  | { name: "scan"; wall: string }
  | { name: "donor"; wall: string }
  | { name: "poster"; wall: string; poster: number }
  | { name: "tab"; wall: string; poster: number; slot: number; check: string }
  | { name: "proof" }
  | { name: "pair"; hash: string }
  | { name: "notfound" };

const WALL = "([A-Z0-9]{56})";

export function parseRoute(pathname: string, search = "", hash = ""): Route {
  const p = pathname.replace(/\/+$/, "") || "/";
  let m: RegExpMatchArray | null;
  if (p === "/") return { name: "home" };
  if (p === "/new") return { name: "new" };
  if (p === "/proof") return { name: "proof" };
  if (p === "/pair") return { name: "pair", hash: hash.replace(/^#/, "") };
  if ((m = p.match(new RegExp(`^/v/${WALL}$`)))) return { name: "console", wall: m[1] };
  if ((m = p.match(new RegExp(`^/v/${WALL}/scan$`)))) return { name: "scan", wall: m[1] };
  if ((m = p.match(new RegExp(`^/w/${WALL}$`)))) return { name: "donor", wall: m[1] };
  if ((m = p.match(new RegExp(`^/w/${WALL}/poster/(\\d{1,4})$`)))) return { name: "poster", wall: m[1], poster: Number(m[2]) };
  if ((m = p.match(new RegExp(`^/t/${WALL}/(\\d{1,4})/(\\d{1,2})$`)))) {
    return { name: "tab", wall: m[1], poster: Number(m[2]), slot: Number(m[3]), check: new URLSearchParams(search).get("c") ?? "" };
  }
  return { name: "notfound" };
}

const listeners = new Set<() => void>();
let current = typeof location !== "undefined" ? location.pathname + location.search + location.hash : "/";

function notify() {
  current = location.pathname + location.search + location.hash;
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") window.addEventListener("popstate", notify);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (opts.replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  notify();
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const href = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
    () => "/",
  );
  const u = new URL(href, "http://x");
  return parseRoute(u.pathname, u.search, u.hash);
}
