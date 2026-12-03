import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Judgment } from "../../moments/lib/api";
import { chooseDraft, deleteRound, fetchRound, fetchRounds } from "../lib/api";

/** The query key of every round query: a choice refreshes them all. */
export const ROUNDS_KEY = ["rounds"] as const;

/** The user's rounds of drafts. */
export function useRounds() {
  return useQuery({ queryKey: [...ROUNDS_KEY, "list"], queryFn: fetchRounds });
}

/** One round with its drafts, read again every `refreshMs`: an agent may still be adding. */
export function useRound(id: string, refreshMs: number) {
  return useQuery({
    queryKey: [...ROUNDS_KEY, "detail", id],
    queryFn: () => fetchRound(id),
    refetchInterval: refreshMs,
  });
}

/** The user's choice of a draft of a round. */
export function useChooseDraft(roundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      songId,
      renderId,
      judgment,
    }: {
      songId: string;
      renderId: string;
      judgment: Judgment;
    }) => chooseDraft(roundId, songId, renderId, judgment),
    onSettled: () => client.invalidateQueries({ queryKey: ROUNDS_KEY }),
  });
}

/** Deleting a round. */
export function useDeleteRound() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteRound(id),
    onSettled: () => client.invalidateQueries({ queryKey: ROUNDS_KEY }),
  });
}
