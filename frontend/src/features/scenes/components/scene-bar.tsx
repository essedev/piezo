import { useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import type { Operation } from "../../patch/lib/operations";
import { MORPHS, clocks, currentScene, freeSceneId, sceneValues } from "../lib/scenes";

interface Props {
  patch: Patch;
  catalog: Catalog;
  apply: (ops: Operation[]) => void;
}

/**
 * The scenes of the patch: a button each to recall it, gliding over the time chosen; saving the
 * knobs as they are now as a new scene; the clock whose bars the choices wait for.
 */
export function SceneBar({ patch, catalog, apply }: Props) {
  const [morph, setMorph] = useState<number>(2);
  const [naming, setNaming] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const scenes = Object.entries(patch.scenes ?? {});
  const current = currentScene(patch);
  const found = clocks(patch);
  return (
    <div
      role="toolbar"
      aria-label={say("Scenes", "Scene")}
      className="absolute bottom-3 left-1/2 z-10 flex max-w-[calc(100%-30rem)] -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-block border border-line bg-panel px-2 py-1.5 text-[12px] text-ink-muted"
    >
      <span className="px-1 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
        {say("Scenes", "Scene")}
      </span>
      {scenes.map(([id, scene]) => (
        <button
          key={id}
          type="button"
          aria-pressed={current === id}
          onClick={() => apply([{ op: "recall_scene", id, morph_s: morph }])}
          onContextMenu={(event) => {
            event.preventDefault();
            setMenu(id);
          }}
          className={`cursor-pointer rounded-block border px-2 py-0.5 text-[12px] ${
            current === id
              ? "border-accent bg-accent/15 text-ink"
              : "border-line-strong text-ink-muted hover:text-ink"
          }`}
        >
          {scene.name}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setNaming(true)}
        className="cursor-pointer rounded-block border border-dashed border-line-strong px-2 py-0.5 text-ink-muted hover:text-ink"
      >
        {say("Save scene", "Salva scena")}
      </button>
      <label className="ml-1 flex items-center gap-1">
        {say("Glide", "Scivola")}
        <select
          value={morph}
          onChange={(event) => setMorph(Number(event.target.value))}
          className="rounded-block border border-line-strong bg-surface px-1 py-0.5 text-ink"
        >
          {MORPHS.map((s) => (
            <option key={s} value={s}>
              {s === 0 ? say("at once", "subito") : `${s} s`}
            </option>
          ))}
        </select>
      </label>
      {found.length > 0 && (
        <label className="flex items-center gap-1">
          {say("Bars from", "Battute da")}
          <select
            value={patch.tempo?.clock ?? ""}
            onChange={(event) =>
              apply([
                event.target.value
                  ? {
                      op: "set_tempo",
                      tempo: {
                        clock: event.target.value,
                        beats_per_bar: patch.tempo?.beats_per_bar ?? 4,
                      },
                    }
                  : { op: "set_tempo" },
              ])
            }
            className="rounded-block border border-line-strong bg-surface px-1 py-0.5 text-ink"
          >
            <option value="">{say("no Pendulum", "nessun Pendolo")}</option>
            {found.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {naming && (
        <NameDialog
          title={say("Save scene", "Salva scena")}
          initial={say(`Scene ${scenes.length + 1}`, `Scena ${scenes.length + 1}`)}
          onClose={() => setNaming(false)}
          onSave={(name) => {
            const id = freeSceneId(patch, name);
            apply([{ op: "set_scene", id, scene: { name, values: sceneValues(patch, catalog) } }]);
          }}
        />
      )}
      {menu && patch.scenes?.[menu] && (
        <SceneMenu
          name={patch.scenes[menu].name}
          onClose={() => setMenu(null)}
          onRename={(name) =>
            apply([{ op: "set_scene", id: menu, scene: { ...patch.scenes![menu], name } }])
          }
          onRewrite={() =>
            apply([
              {
                op: "set_scene",
                id: menu,
                scene: { name: patch.scenes![menu].name, values: sceneValues(patch, catalog) },
              },
            ])
          }
          onRemove={() => apply([{ op: "remove_scene", id: menu }])}
        />
      )}
    </div>
  );
}

function NameDialog(props: {
  title: string;
  initial: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(props.initial);
  const valid = name.trim().length > 0;
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          props.onSave(name.trim());
          props.onClose();
        }}
      >
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          {say("Name", "Nome")}
          <input
            autoFocus
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            className="rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
        </label>
        <DialogButtons>
          <DialogButton type="button" onClick={props.onClose}>
            {say("Cancel", "Annulla")}
          </DialogButton>
          <DialogButton tone="main" type="submit" disabled={!valid}>
            {say("Save", "Salva")}
          </DialogButton>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function SceneMenu(props: {
  name: string;
  onClose: () => void;
  onRename: (name: string) => void;
  onRewrite: () => void;
  onRemove: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  if (renaming) {
    return (
      <NameDialog
        title={say("Rename scene", "Rinomina scena")}
        initial={props.name}
        onClose={props.onClose}
        onSave={props.onRename}
      />
    );
  }
  const run = (action: () => void) => () => {
    action();
    props.onClose();
  };
  return (
    <Dialog title={say(`Scene ${props.name}`, `Scena ${props.name}`)} onClose={props.onClose}>
      <DialogButtons>
        <DialogButton type="button" onClick={() => setRenaming(true)}>
          {say("Rename", "Rinomina")}
        </DialogButton>
        <DialogButton type="button" onClick={run(props.onRewrite)}>
          {say("Rewrite with the knobs as they are now", "Riscrivi con le manopole di adesso")}
        </DialogButton>
        <DialogButton tone="danger" type="button" onClick={run(props.onRemove)}>
          {say("Delete", "Elimina")}
        </DialogButton>
      </DialogButtons>
    </Dialog>
  );
}
