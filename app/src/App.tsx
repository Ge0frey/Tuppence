import { useEffect } from "react";
import { useRoute } from "./router";
import { Console } from "./screens/Console";
import { Donor } from "./screens/Donor";
import { Landing } from "./screens/Landing";
import { NotFound } from "./screens/NotFound";
import { Poster } from "./screens/Poster";
import { Pair } from "./screens/Pair";
import { Proof } from "./screens/Proof";
import { Scanner } from "./screens/Scanner";
import { StartWall } from "./screens/StartWall";
import { TabInfo } from "./screens/TabInfo";

const TITLES: Record<string, string> = {
  home: "Tuppence · prepaid meals as paper tabs",
  new: "Start a wall · Tuppence",
  console: "Vendor console · Tuppence",
  scan: "Scan a tab · Tuppence",
  donor: "Donor view · Tuppence",
  poster: "Poster · Tuppence",
  proof: "Proof · Tuppence",
  pair: "Pair a scanner · Tuppence",
  tab: "A prepaid meal · Tuppence",
  notfound: "Not found · Tuppence",
};

export function App() {
  const route = useRoute();
  useEffect(() => {
    document.title = TITLES[route.name] ?? TITLES.home;
  }, [route.name]);

  switch (route.name) {
    case "home":
      return <Landing />;
    case "new":
      return <StartWall />;
    case "console":
      return <Console key={route.wall} wall={route.wall} />;
    case "scan":
      return <Scanner key={route.wall} wall={route.wall} />;
    case "donor":
      return <Donor key={route.wall} wall={route.wall} />;
    case "poster":
      return <Poster key={`${route.wall}/${route.poster}`} wall={route.wall} poster={route.poster} />;
    case "proof":
      return <Proof />;
    case "pair":
      return <Pair hash={route.hash} />;
    case "tab":
      return <TabInfo key={`${route.wall}/${route.poster}/${route.slot}`} wall={route.wall} poster={route.poster} slot={route.slot} check={route.check} />;
    default:
      return <NotFound />;
  }
}
