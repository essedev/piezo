import type { Catalog } from "@engine/piezo_engine";
import { cableKey, moduleSpec, type Patch, type Position } from "@engine/patch";
import { freeModuleId, type Operation } from "../../patch/lib/operations";
import { NEW_FRAME, freeFrame } from "../../canvas/lib/frames";
import type { CanvasTarget } from "../../canvas/components/patch-canvas";
import { Menu, MenuItem } from "./menu";

interface Props {
  target: CanvasTarget;
  at: Position;
  patch: Patch;
  catalog: Catalog;
  apply: (ops: Operation[]) => void;
  onStudy: (moduleId: string) => void;
  onClose: () => void;
}

// What a right click (or a double click on the empty canvas) offers, by target.
export function CanvasMenu({ target, at, patch, catalog, apply, onStudy, onClose }: Props) {
  const run = (ops: Operation[]) => {
    apply(ops);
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
        {catalog.modules.map((spec) => (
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

  if (target.kind === "module") {
    const module = patch.modules.find((m) => m.id === target.id);
    const spec = module && moduleSpec(catalog, module.type);
    if (!module || !spec) return null;
    const position = patch.layout.modules[module.id] ?? { x: 0, y: 0 };
    return (
      <Menu at={at} title={`${spec.label} · ${module.id}`} label="Modulo" onClose={onClose}>
        <MenuItem
          autoFocus
          onSelect={() => {
            onStudy(module.id);
            onClose();
          }}
        >
          Studio
        </MenuItem>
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
  return (
    <Menu
      at={at}
      title={`Cavo ${cable.from.module} → ${cable.to.module}`}
      label="Cavo"
      onClose={onClose}
    >
      <MenuItem
        autoFocus
        danger
        hint="Canc"
        onSelect={() => run([{ op: "disconnect", from: cable.from, to: cable.to }])}
      >
        Scollega
      </MenuItem>
    </Menu>
  );
}
