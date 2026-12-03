import type { Catalog } from "@engine/piezo_engine";
import { OUTLET, SUB_PREFIX, cableKey, moduleSpec, type Patch, type Position } from "@engine/patch";
import { freeModuleId, type Operation } from "../../patch/lib/operations";
import { NEW_FRAME, freeFrame } from "../../canvas/lib/frames";
import type { CanvasTarget } from "../../canvas/components/patch-canvas";
import type { LayerListening } from "../../layers/hooks/use-layers";
import { flatten } from "../../layers/lib/layers";
import { exposeOp, knobMoving } from "../../subpatch/lib/subpatch";
import { Menu, MenuItem } from "./menu";

interface Props {
  target: CanvasTarget;
  at: Position;
  patch: Patch;
  catalog: Catalog;
  apply: (ops: Operation[]) => void;
  onStudy: (moduleId: string) => void;
  onClose: () => void;
  // Mute, solo and "listen here": what the user hears, never the patch; null when the user
  // turned the layers off.
  listen: LayerListening | null;
  // What can be added here: inside a sub-patch also its jacks.
  addable: Catalog;
  // Opens a sub-patch instance; closes a selection in a new sub-patch.
  onEnter: (moduleId: string) => void;
  // Null inside a sub-patch: a sub-patch holds no other.
  onCreateSubPatch: ((ids: string[]) => void) | null;
  // Inside a sub-patch: its parameters can become the sub-patch's knobs.
  inside: boolean;
  // The library of voices; null when the user turned it off, and inside a sub-patch.
  voices: VoiceMenu | null;
}

/** What the canvas menu asks of the library of voices. */
export interface VoiceMenu {
  onInsert: (at: Position) => void;
  onRefresh: (definition: string) => void;
  onSave: (definition: string) => void;
}

// What a right click (or a double click on the empty canvas) offers, by target.
export function CanvasMenu(props: Props) {
  const { target, at, patch, catalog, apply, onStudy, onClose, listen, addable } = props;
  const run = (ops: Operation[]) => {
    apply(ops);
    onClose();
  };
  const then = (action: () => void) => () => {
    action();
    onClose();
  };

  if (target.kind === "pane") {
    const frame = freeFrame(patch);
    return (
      <Menu at={at} title="Aggiungi modulo" label="Aggiungi modulo" onClose={onClose}>
        <MenuItem
          autoFocus
          hint="▭"
          onSelect={() =>
            run([
              {
                op: "set_frame",
                id: frame.id,
                frame: {
                  title: frame.title,
                  x: Math.round(target.flow.x),
                  y: Math.round(target.flow.y),
                  ...NEW_FRAME,
                },
              },
            ])
          }
        >
          Cornice
        </MenuItem>
        {props.voices && (
          <MenuItem
            hint="◇"
            onSelect={then(() =>
              props.voices?.onInsert({
                x: Math.round(target.flow.x - 90),
                y: Math.round(target.flow.y - 60),
              }),
            )}
          >
            Voce dalla libreria…
          </MenuItem>
        )}
        {addable.modules.map((spec) => (
          <MenuItem
            key={spec.type}
            hint="+"
            onSelect={() =>
              run([
                {
                  op: "add_module",
                  id: freeModuleId(patch, catalog, spec.type),
                  type: spec.type,
                  position: {
                    x: Math.round(target.flow.x - 90),
                    y: Math.round(target.flow.y - 60),
                  },
                },
              ])
            }
          >
            {spec.label}
          </MenuItem>
        ))}
      </Menu>
    );
  }

  if (target.kind === "selection") {
    const create = props.onCreateSubPatch;
    if (!create) return null;
    return (
      <Menu at={at} title={`${target.ids.length} moduli`} label="Selezione" onClose={onClose}>
        <MenuItem autoFocus onSelect={then(() => create(target.ids))}>
          Crea sub-patch
        </MenuItem>
      </Menu>
    );
  }

  if (target.kind === "module") {
    const module = patch.modules.find((m) => m.id === target.id);
    const spec = module && moduleSpec(catalog, module.type);
    if (!module || !spec) return null;
    const position = patch.layout.modules[module.id] ?? { x: 0, y: 0 };
    const sounds = listen ? spec.outputs.filter((p) => p.signal === "audio") : [];
    const probe = listen?.state.probe ?? null;
    return (
      <Menu at={at} title={`${spec.label} · ${module.id}`} label="Modulo" onClose={onClose}>
        {module.type.startsWith(SUB_PREFIX) ? (
          <MenuItem autoFocus onSelect={then(() => props.onEnter(module.id))}>
            Apri la sub-patch
          </MenuItem>
        ) : (
          <MenuItem
            autoFocus
            onSelect={() => {
              onStudy(module.id);
              onClose();
            }}
          >
            Studio
          </MenuItem>
        )}
        {props.onCreateSubPatch && (
          <MenuItem onSelect={then(() => props.onCreateSubPatch?.([module.id]))}>
            Crea sub-patch
          </MenuItem>
        )}
        {voiceItems(props.voices, patch, module.type, then)}
        {sounds.map((port) => {
          const here = probe?.module === module.id && probe.port === port.id;
          const where = sounds.length > 1 ? ` · ${port.label}` : "";
          return (
            <MenuItem
              key={port.id}
              onSelect={then(() => listen?.toggleProbe({ module: module.id, port: port.id }))}
            >
              {here ? `Smetti di ascoltare qui${where}` : `Ascolta qui${where}`}
            </MenuItem>
          );
        })}
        <MenuItem
          onSelect={() =>
            run([
              {
                op: "add_module",
                id: freeModuleId(patch, catalog, module.type),
                type: module.type,
                params: { ...module.params },
                position: { x: position.x + 32, y: position.y + 32 },
              },
            ])
          }
        >
          Duplica
        </MenuItem>
        <MenuItem
          onSelect={() =>
            run(
              spec.params.map((p) => ({
                op: "set_param",
                module: module.id,
                param: p.id,
                value: p.default,
              })),
            )
          }
        >
          Ripristina valori
        </MenuItem>
        {props.inside &&
          spec.params.map((p) => {
            const knob = knobMoving(patch, module.id, p.id);
            const expose = exposeOp(patch, catalog, module.id, p.id);
            return knob ? (
              <MenuItem key={p.id} onSelect={() => run([{ op: "remove_macro", id: knob.id }])}>
                Togli la manopola esposta {knob.label}
              </MenuItem>
            ) : (
              expose && (
                <MenuItem key={p.id} onSelect={() => run([expose])}>
                  Esponi {p.label}
                </MenuItem>
              )
            );
          })}
        <MenuItem danger hint="Canc" onSelect={() => run([{ op: "remove_module", id: module.id }])}>
          Elimina
        </MenuItem>
      </Menu>
    );
  }

  if (target.kind === "frame") {
    const frame = patch.layout.frames?.[target.id];
    if (!frame) return null;
    return (
      <Menu at={at} title={`Cornice · ${frame.title}`} label="Cornice" onClose={onClose}>
        <MenuItem
          autoFocus
          danger
          hint="Canc"
          onSelect={() => run([{ op: "remove_frame", id: target.id }])}
        >
          Elimina cornice
        </MenuItem>
      </Menu>
    );
  }

  const cable = patch.cables.find((c) => cableKey(c) === target.key);
  if (!cable) return null;
  const key = target.key;
  const layer = listen && flatten(listen.layers).find((l) => l.cables.includes(key));
  return (
    <Menu
      at={at}
      title={`Cavo ${cable.from.module} → ${cable.to.module}`}
      label="Cavo"
      onClose={onClose}
    >
      {listen && (
        <MenuItem autoFocus onSelect={then(() => listen.toggleMute([key]))}>
          {listen.state.muted.has(key) ? "Togli il muto" : "Muto"}
        </MenuItem>
      )}
      {listen && layer && (
        <MenuItem onSelect={then(() => listen.toggleSolo(layer.id))}>
          {listen.state.soloed.has(layer.id) ? "Togli il solo" : `Solo: ${layer.title}`}
        </MenuItem>
      )}
      <MenuItem
        autoFocus={!listen}
        danger
        hint="Canc"
        onSelect={() => run([{ op: "disconnect", from: cable.from, to: cable.to }])}
      >
        Scollega
      </MenuItem>
    </Menu>
  );
}

// On a sub-patch instance: bring its copy up to date from the voice it came from, or save it
// as a voice when it has an Uscita to be heard through.
function voiceItems(
  voices: VoiceMenu | null,
  patch: Patch,
  type: string,
  then: (action: () => void) => () => void,
) {
  if (!voices || !type.startsWith(SUB_PREFIX)) return null;
  const id = type.slice(SUB_PREFIX.length);
  const definition = patch.definitions?.[id];
  if (!definition) return null;
  return (
    <>
      {definition.source_patch_id && (
        <MenuItem onSelect={then(() => voices.onRefresh(id))}>Aggiorna dalla libreria</MenuItem>
      )}
      {definition.patch.modules.some((m) => m.type === OUTLET) && (
        <MenuItem onSelect={then(() => voices.onSave(id))}>Salva come voce</MenuItem>
      )}
    </>
  );
}
