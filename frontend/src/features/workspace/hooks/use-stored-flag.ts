import { useCallback, useState } from "react";

function read(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === "1";
  } catch {
    return fallback;
  }
}

/** An on/off preference of this browser (a view setting), remembered across reloads. */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const [flag, setFlag] = useState(() => read(key, fallback));
  const set = useCallback(
    (on: boolean) => {
      setFlag(on);
      try {
        localStorage.setItem(key, on ? "1" : "0");
      } catch {
        // Not remembered across reloads: the setting itself still works.
      }
    },
    [key],
  );
  return [flag, set];
}
