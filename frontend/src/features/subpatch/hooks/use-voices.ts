import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Patch } from "@engine/patch";
import { createSavedPatch } from "../../documents/lib/api";
import { LIBRARY_KEY } from "../../documents/hooks/use-library";
import { fetchVoices } from "../lib/voices-api";

// Under the library's key: a save, a rename or a delete anywhere refreshes the voices too.
const VOICES_KEY = [...LIBRARY_KEY, "voices"] as const;

/** The library of voices. */
export function useVoices() {
  return useQuery({ queryKey: VOICES_KEY, queryFn: fetchVoices });
}

/** Saving a sub-patch as a voice: a new saved patch, which refreshes the library. */
export function useSaveVoice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ name, graph }: { name: string; graph: Patch }) => createSavedPatch(name, graph),
    onSettled: () => client.invalidateQueries({ queryKey: LIBRARY_KEY }),
  });
}
