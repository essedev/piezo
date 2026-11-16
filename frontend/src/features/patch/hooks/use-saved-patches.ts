import { useEffect, useSyncExternalStore } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { openSavedPatches, savedPatchesState, subscribeSavedPatches } from "../lib/saved-patches";
import { browserLegacyCopies } from "../lib/storage";

// "Le mie patch" of the logged-in user: opened when the workspace mounts (after every login),
// which also moves the copies an older piezo left in this browser to the server.
export function useSavedPatches(catalog: Catalog) {
  useEffect(() => {
    void openSavedPatches(catalog, browserLegacyCopies);
  }, [catalog]);
  return useSyncExternalStore(subscribeSavedPatches, savedPatchesState);
}
