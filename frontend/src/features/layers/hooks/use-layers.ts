// What the user isolates while the patch plays: kept by the page, never in the patch, and sent
// to the running engine whenever what it silences changes.
import { useEffect, useMemo, useState } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch, PortRef } from "@engine/patch";
import type { AudioEngine } from "../../../audio/audio-engine";
import {
  LISTEN_ALL,
  isolating,
  layersOf,
  pruned,
  silencedCables,
  type Layer,
  type ListeningState,
} from "../lib/layers";

/** The layers of the patch, what is isolated, and the ways to change it. */
export interface LayerListening {
  layers: Layer[];
  state: ListeningState;
  silenced: ReadonlySet<string>;
  isolating: boolean;
  toggleMute: (cables: string[]) => void;
  toggleSolo: (layerId: string) => void;
  toggleProbe: (output: PortRef) => void;
  listenAll: () => void;
}

const sameOutput = (a: PortRef | null, b: PortRef) =>
  a !== null && a.module === b.module && a.port === b.port;

/**
 * The layers of the patch and what the user isolates, sent to the running engine. With the
 * feature turned off the whole patch plays, and what was isolated is forgotten.
 */
export function useLayers(
  patch: Patch,
  catalog: Catalog,
  engine: AudioEngine | null,
  enabled: boolean,
) {
  const [stored, setStored] = useState<ListeningState>(LISTEN_ALL);
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (wasEnabled !== enabled) {
    setWasEnabled(enabled);
    if (!enabled) setStored(LISTEN_ALL);
  }
  const layers = useMemo(() => layersOf(patch, catalog), [patch, catalog]);
  // What the patch lost is left out, not forgotten: an undo brings a cable back still muted.
  const state = useMemo(() => pruned(stored, patch, layers), [stored, patch, layers]);
  const silenced = useMemo(() => silencedCables(layers, state), [layers, state]);

  // A knob turn makes a new patch and new sets with the same content: the engine hears only
  // about a real change.
  const signature = [...silenced].sort().join("|");
  // Module ids have no dot (MODULE_ID), so the key splits back at its first one.
  const probeKey = state.probe ? `${state.probe.module}.${state.probe.port}` : "";
  useEffect(() => {
    if (!engine) return;
    const dot = probeKey.indexOf(".");
    const probe =
      dot > 0 ? { module: probeKey.slice(0, dot), port: probeKey.slice(dot + 1) } : null;
    engine.listen(signature ? signature.split("|") : [], probe);
  }, [engine, signature, probeKey]);

  return useMemo<LayerListening>(
    () => ({
      layers,
      state,
      silenced,
      isolating: isolating(state),
      toggleMute: (cables) =>
        setStored((s) => {
          const muted = new Set(s.muted);
          const all = cables.every((key) => muted.has(key));
          cables.forEach((key) => (all ? muted.delete(key) : muted.add(key)));
          return { ...s, muted };
        }),
      toggleSolo: (layerId) =>
        setStored((s) => {
          const soloed = new Set(s.soloed);
          if (!soloed.delete(layerId)) soloed.add(layerId);
          return { ...s, soloed };
        }),
      toggleProbe: (output) =>
        setStored((s) => ({ ...s, probe: sameOutput(s.probe, output) ? null : output })),
      listenAll: () => setStored(LISTEN_ALL),
    }),
    [layers, state, silenced],
  );
}
