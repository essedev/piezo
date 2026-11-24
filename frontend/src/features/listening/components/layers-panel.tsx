import type { Catalog } from "@engine/piezo_engine";
import { moduleSpec, type Patch } from "@engine/patch";
import type { Listening } from "../hooks/use-listening";
import { layerMuted, moduleName, type Layer } from "../lib/layers";

interface Props {
  listening: Listening;
  patch: Patch;
  catalog: Catalog;
  onClose: () => void;
  // Lower in the immersive view, clear of the bar that slides in from the top.
  immersive: boolean;
}

/**
 * The layers of the patch with a mute and a solo each, as on a mixing desk: what the user
 * hears while it plays, never what the patch is.
 */
export function LayersPanel({ listening, patch, catalog, onClose, immersive }: Props) {
  const { layers, state, isolating, listenAll } = listening;
  const probe = state.probe;
  const probedPort =
    probe &&
    moduleSpec(catalog, patch.modules.find((m) => m.id === probe.module)?.type ?? "")?.outputs.find(
      (p) => p.id === probe.port,
    );

  return (
    <section
      aria-label="Livelli"
      className={`panel-in absolute left-3 z-20 flex max-h-[60%] w-72 flex-col overflow-hidden rounded-block border border-line bg-panel/95 shadow-2xl shadow-black/60 backdrop-blur ${immersive ? "top-14" : "top-3"}`}
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="flex-1 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
          Livelli
        </h2>
        <button
          type="button"
          onClick={listenAll}
          disabled={!isolating}
          className="cursor-pointer rounded-block px-1.5 py-0.5 font-mono text-[10px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
        >
          Ascolta tutto
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi i livelli"
          className="flex size-6 cursor-pointer items-center justify-center rounded-block text-ink-muted hover:bg-panel-head hover:text-ink"
        >
          ×
        </button>
      </header>
      {probe && (
        <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12px] text-ink">
          <p className="min-w-0 flex-1">
            Senti solo {moduleName(patch, catalog, probe.module)}
            {probedPort && `, ${probedPort.label.toLowerCase()}`}: i livelli tornano quando smetti.
          </p>
          <button
            type="button"
            onClick={() => listening.toggleProbe(probe)}
            className="shrink-0 cursor-pointer rounded-block border border-line px-2 py-1 font-mono text-[10px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
          >
            Smetti
          </button>
        </div>
      )}
      {layers.length > 0 ? (
        <ul className="min-h-0 overflow-y-auto py-1">
          {layers.map((layer) => (
            <LayerRow key={layer.id} layer={layer} depth={0} audible listening={listening} />
          ))}
        </ul>
      ) : (
        <p className="px-3 py-3 text-[12px] leading-relaxed text-ink-muted">
          Questa patch arriva all'Altoparlante come un suono solo. Per sentirne un pezzo, fai clic
          destro su un modulo e scegli Ascolta qui.
        </p>
      )}
    </section>
  );
}

function LayerRow({
  layer,
  depth,
  audible: parentAudible,
  listening,
}: {
  layer: Layer;
  depth: number;
  audible: boolean;
  listening: Listening;
}) {
  const { state, silenced } = listening;
  const audible = parentAudible && !layer.cables.some((key) => silenced.has(key));
  const muted = layerMuted(layer, state);
  const soloed = state.soloed.has(layer.id);
  return (
    <li>
      <div className="flex items-center gap-1.5 py-1 pr-2" style={{ paddingLeft: 12 + depth * 14 }}>
        <span
          title={layer.title}
          className={`min-w-0 flex-1 truncate text-[12px] ${audible ? "text-ink" : "text-ink-faint"}`}
        >
          {layer.title}
        </span>
        <Toggle
          label="M"
          name={`Muto: ${layer.title}`}
          pressed={muted}
          onClick={() => listening.toggleMute(layer.cables)}
        />
        <Toggle
          label="S"
          name={`Solo: ${layer.title}`}
          pressed={soloed}
          onClick={() => listening.toggleSolo(layer.id)}
        />
      </div>
      {layer.children.length > 0 && (
        <ul>
          {layer.children.map((child) => (
            <LayerRow
              key={child.id}
              layer={child}
              depth={depth + 1}
              audible={audible}
              listening={listening}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function Toggle({
  label,
  name,
  pressed,
  onClick,
}: {
  label: string;
  name: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={pressed}
      title={name}
      onClick={onClick}
      className={`flex size-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[3px] border font-mono text-[10px] ${
        pressed
          ? "border-accent bg-accent text-panel"
          : "border-line text-ink-muted hover:bg-panel-head hover:text-ink"
      }`}
    >
      {label}
    </button>
  );
}
