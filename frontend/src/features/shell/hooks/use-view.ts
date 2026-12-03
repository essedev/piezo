import { useCallback, useEffect, useState } from "react";

/**
 * The screens after login: the main menu, the workspace on the live patch, a saved moment, a
 * round of drafts, a song.
 */
export type View = "home" | "patch" | "moment" | "round" | "song";

type Item = "moment" | "round" | "song";
type Page = Exclude<View, Item>;

const PATHS: Record<Page, string> = { home: "/", patch: "/patch" };
// The screens of one item: their address names the item.
const ITEMS: Record<Item, string> = { moment: "momenti", round: "bozze", song: "brani" };
const ITEM = /^\/(momenti|bozze|brani)\/([0-9a-f-]{36})$/;

interface Location {
  view: View;
  // The moment or the round the view shows.
  item: string | null;
}

function fromPath(path: string): Location {
  const match = ITEM.exec(path);
  if (match) {
    const view = (Object.keys(ITEMS) as Item[]).find((key) => ITEMS[key] === match[1])!;
    return { view, item: match[2] };
  }
  return { view: path === PATHS.patch ? "patch" : "home", item: null };
}

function pathOf({ view, item }: Location): string {
  return view === "home" || view === "patch" ? PATHS[view] : `/${ITEMS[view]}/${item}`;
}

// The screen follows the address, so a reload keeps it and the browser's back button goes
// from the workspace, a moment or a round to the main menu. Production serves the page for any
// unknown path.
export function useView() {
  const [location, setLocation] = useState<Location>(() => fromPath(window.location.pathname));

  useEffect(() => {
    const onPop = () => setLocation(fromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((next: Location) => {
    const path = pathOf(next);
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    setLocation(next);
  }, []);

  const go = useCallback((view: Page) => navigate({ view, item: null }), [navigate]);
  const openMoment = useCallback(
    (id: string) => navigate({ view: "moment", item: id }),
    [navigate],
  );
  const openRound = useCallback((id: string) => navigate({ view: "round", item: id }), [navigate]);
  const openSong = useCallback((id: string) => navigate({ view: "song", item: id }), [navigate]);

  return { view: location.view, item: location.item, go, openMoment, openRound, openSong };
}
