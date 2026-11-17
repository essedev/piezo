import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import { movesOnItsOwn } from "../../catalog/lib/characteristics";
import { soundSignature } from "../../patch/lib/saved-patches";
import { demoPatch, fetchDemos, type Demo } from "../lib/api";

/** A demo checked against the catalog, with whether it plays as soon as the audio starts. */
export interface ReadyDemo extends Demo {
  graph: Patch;
  moves: boolean;
}

/** The demos, ready to open, and their names by sound: a patch that sounds like one is not lost. */
export function useDemos(catalog: Catalog) {
  const query = useQuery({ queryKey: ["demos"], queryFn: fetchDemos, staleTime: Infinity });
  const demos = useMemo<ReadyDemo[] | undefined>(
    () =>
      query.data?.map((demo) => {
        const graph = demoPatch(demo, catalog);
        return { ...demo, graph, moves: movesOnItsOwn(graph, catalog) };
      }),
    [query.data, catalog],
  );
  const sounds = useMemo(
    () => new Map(demos?.map((d) => [soundSignature(d.graph), d.name])),
    [demos],
  );
  return { query, demos, sounds };
}
