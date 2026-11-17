import { useCallback, useEffect, useState } from "react";

/** The screens after login: the main menu, the workspace on the live patch, a saved moment. */
export type View = "home" | "patch" | "moment";

const PATHS: Record<Exclude<View, "moment">, string> = { home: "/", patch: "/patch" };
const MOMENT = /^\/momenti\/([0-9a-f-]{36})$/;

interface Location {
  view: View;
  moment: string | null;
}

function fromPath(path: string): Location {
  const moment = MOMENT.exec(path)?.[1] ?? null;
  if (moment) return { view: "moment", moment };
  return { view: path === PATHS.patch ? "patch" : "home", moment: null };
}

function pathOf({ view, moment }: Location): string {
  return view === "moment" ? `/momenti/${moment}` : PATHS[view];
}

// The screen follows the address, so a reload keeps it and the browser's back button goes
// from the workspace or a moment to the main menu. Production serves the page for any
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

  const go = useCallback(
    (view: Exclude<View, "moment">) => navigate({ view, moment: null }),
    [navigate],
  );
  const openMoment = useCallback(
    (id: string) => navigate({ view: "moment", moment: id }),
    [navigate],
  );

  return { view: location.view, moment: location.moment, go, openMoment };
}
