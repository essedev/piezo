import { useEffect } from "react";

// The browser tab says which patch is open and whether it has unsaved changes.
export function useDocumentTitle(name: string | null, dirty: boolean) {
  useEffect(() => {
    document.title = name === null ? "piezo" : `${dirty ? "• " : ""}${name} · piezo`;
    return () => {
      document.title = "piezo";
    };
  }, [name, dirty]);
}
