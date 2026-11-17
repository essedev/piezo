import { useCallback, useEffect, useState } from "react";

/** The two screens after login: the main menu and the workspace on the live patch. */
export type View = "home" | "patch";

const PATHS: Record<View, string> = { home: "/", patch: "/patch" };

function fromPath(path: string): View {
  return path === PATHS.patch ? "patch" : "home";
}

// The screen follows the address, so a reload keeps it and the browser's back button goes
// from the workspace to the main menu. Production serves the page for any unknown path.
export function useView() {
  const [view, setView] = useState<View>(() => fromPath(window.location.pathname));

  useEffect(() => {
    const onPop = () => setView(fromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((next: View) => {
    if (fromPath(window.location.pathname) !== next) {
      window.history.pushState(null, "", PATHS[next]);
    }
    setView(next);
  }, []);

  return { view, go };
}
