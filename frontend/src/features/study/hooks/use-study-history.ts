import { useCallback, useEffect, useState } from "react";

const KEY = "piezo.study.page";
// Enough to walk back through a reading session; older pages drop off the front.
const LIMIT = 50;

interface History {
  entries: string[];
  index: number;
}

/** The page last open in Studio in this browser, if any. */
export function rememberedPage(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Back and forward inside the Studio panel, like a browser tab; the open page is remembered. */
export function useStudyHistory(initial: () => string) {
  const [history, setHistory] = useState<History>(() => ({ entries: [initial()], index: 0 }));
  const current = history.entries[history.index]!;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, current);
    } catch {
      // Not remembered across reloads: the panel still opens on its first page.
    }
  }, [current]);

  // A new page drops the forward entries, as a link does in a browser.
  const go = useCallback(
    (page: string) =>
      setHistory((h) => {
        if (h.entries[h.index] === page) return h;
        const entries = [...h.entries.slice(0, h.index + 1), page].slice(-LIMIT);
        return { entries, index: entries.length - 1 };
      }),
    [],
  );
  const back = useCallback(
    () => setHistory((h) => ({ ...h, index: Math.max(0, h.index - 1) })),
    [],
  );
  const forward = useCallback(
    () => setHistory((h) => ({ ...h, index: Math.min(h.entries.length - 1, h.index + 1) })),
    [],
  );

  return {
    current,
    go,
    back,
    forward,
    canBack: history.index > 0,
    canForward: history.index < history.entries.length - 1,
  };
}
