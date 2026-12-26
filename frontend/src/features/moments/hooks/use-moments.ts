import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  annotateMoment,
  createMoment,
  deleteAnnotation,
  deleteMoment,
  fetchMoment,
  fetchMoments,
  fetchSearchStatus,
  renderMoment,
  retitleMoment,
  type NewAnnotation,
  type NewMoment,
} from "../lib/api";

/** The query key of every moment query: a change to any moment invalidates them all. */
export const MOMENTS_KEY = ["moments"] as const;

const momentKey = (id: string) => [...MOMENTS_KEY, "detail", id] as const;

/** "I miei momenti", page by page, newest first. */
export function useMomentPages() {
  return useInfiniteQuery({
    queryKey: [...MOMENTS_KEY, "pages"],
    queryFn: ({ pageParam }) => fetchMoments(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
  });
}

/** Whether the server can search moments by description; it changes only when it restarts. */
export function useSearchStatus() {
  return useQuery({
    queryKey: ["moments-search-status"],
    queryFn: fetchSearchStatus,
    staleTime: Infinity,
  });
}

/** One moment in full. */
export function useMoment(id: string) {
  return useQuery({ queryKey: momentKey(id), queryFn: () => fetchMoment(id) });
}

/** Saving, retitling, deleting, rendering and judging moments; each refreshes the moments. */
export function useMomentMutations() {
  const client = useQueryClient();
  const settled = () => client.invalidateQueries({ queryKey: MOMENTS_KEY });
  return {
    save: useMutation({ mutationFn: (m: NewMoment) => createMoment(m), onSettled: settled }),
    retitle: useMutation({
      mutationFn: ({ id, title }: { id: string; title: string | null }) => retitleMoment(id, title),
      onSettled: settled,
    }),
    remove: useMutation({ mutationFn: (id: string) => deleteMoment(id), onSettled: settled }),
    rerender: useMutation({ mutationFn: (id: string) => renderMoment(id), onSettled: settled }),
    annotate: useMutation({
      mutationFn: ({ id, annotation }: { id: string; annotation: NewAnnotation }) =>
        annotateMoment(id, annotation),
      onSettled: settled,
    }),
    unannotate: useMutation({
      mutationFn: ({ id, annotationId }: { id: string; annotationId: string }) =>
        deleteAnnotation(id, annotationId),
      onSettled: settled,
    }),
  };
}
