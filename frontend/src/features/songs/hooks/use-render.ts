import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { apiCall } from "../../../lib/api-client";
import { ROUNDS_KEY } from "../../drafts/hooks/use-drafts";
import { rendersPath, running, startRender, type RenderState } from "../lib/render";

/** Resume the latest render on entry, then follow that exact job while it runs. */
export function useRender(id: string, version: number, loop: boolean) {
  const client = useQueryClient();
  const key = ["song-render", id, loop] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => {
      const current = client.getQueryData<RenderState | null>(key);
      const suffix = current && running(current) ? `/${current.id}` : `?loop=${loop}`;
      return apiCall<RenderState | null>(rendersPath(id) + suffix, { signal });
    },
    refetchInterval: ({ state }) => {
      if (state.error) return false;
      const render = state.data;
      if (running(render)) return 1000;
      const expiry = render?.stems_expire_at ?? render?.expires_at;
      return expiry ? Math.max(1000, Date.parse(expiry) - Date.now() + 100) : false;
    },
    retry: 1,
  });
  const start = useMutation({
    mutationFn: (stems: boolean) => startRender(id, version, loop, stems),
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onSuccess: (render) => client.setQueryData(key, render),
  });
  const result = query.data;
  useEffect(() => {
    if (result?.status === "done" && start.data?.id === result.id) {
      void client.invalidateQueries({ queryKey: ROUNDS_KEY });
      void client.invalidateQueries({ queryKey: ["songs", "list"] });
    }
  }, [client, result?.id, result?.status, start.data?.id]);
  return { query, start };
}
