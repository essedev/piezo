// Which folders of "Le mie patch" this browser keeps open: a view setting, remembered across
// reloads, closed by default so that a folder tidies the list.
import { useCallback, useState } from "react";

const KEY = "piezo.library.open-folders";

function read(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

/** The ids of the open folders and the way to open or close one. */
export function useOpenFolders(): [ReadonlySet<string>, (id: string, open: boolean) => void] {
  const [open, setOpen] = useState(read);
  const toggle = useCallback((id: string, on: boolean) => {
    setOpen((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]));
      } catch {
        // Not remembered across reloads: opening and closing still work.
      }
      return next;
    });
  }, []);
  return [open, toggle];
}
