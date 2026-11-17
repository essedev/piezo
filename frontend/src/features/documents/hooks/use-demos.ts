import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import { fetchDemos, type Demo } from "../lib/api";

/** A demo with whether it plays as soon as the audio starts. */
export interface ReadyDemo extends Demo {
  moves: boolean;
}

/** The demos from the server, each marked with whether it moves on its own. */
export function useDemos(catalog: Catalog) {
  const query = useQuery({ queryKey: ["demos"], queryFn: fetchDemos, staleTime: Infinity });
  const demos = useMemo<ReadyDemo[] | undefined>(
    () =>
      query.data?.map((demo) => ({
        ...demo,
        moves: movesOnItsOwn({ modules: demo.module_types.map((type) => ({ type })) }, catalog),
      })),
    [query.data, catalog],
  );
  return { query, demos };
}
