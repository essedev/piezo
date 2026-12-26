import { useCallback, useEffect, useState } from "react";
import { locationOf, pathOf, type Location, type Page } from "../lib/paths";

/**
 * The screen the address names, and the ways to go to another: the browser's back button goes
 * from the workspace, a moment, a round or a song to the main menu.
 */
export function useView() {
  const [location, setLocation] = useState<Location>(() => locationOf(window.location.pathname));

  useEffect(() => {
    // The Italian address of an item becomes the current one, without a step in the history.
    const here = locationOf(window.location.pathname);
    if (here.item !== null && pathOf(here) !== window.location.pathname)
      window.history.replaceState(null, "", pathOf(here));
    const onPop = () => setLocation(locationOf(window.location.pathname));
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
