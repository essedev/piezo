import { say } from "@engine/locale";
import type { TopMenu } from "../lib/menu-model";
import { Wordmark } from "./chrome";
import { HeldNotes } from "./held-notes";
import { MenuBar } from "./menu-bar";

interface Props {
  menus: TopMenu[];
  name: string;
  dirty: boolean;
  audio: React.ReactNode;
  // The notes held right now, shown next to the audio.
  active: ReadonlySet<number>;
  onHome: () => void;
  onMenuOpenChange: (open: boolean) => void;
  // Recording a moment: the button, its LED and timer.
  record: React.ReactNode;
  // Extra controls at the right end, before the audio (the way out of the immersive view).
  extra?: React.ReactNode;
}

/**
 * The bar of the workspace, on one row: logo (to the main menu), menus, the patch's name, the
 * recording of a moment, the notes held and the audio. When room runs out the name gives way first.
 */
export function WorkspaceBar({
  menus,
  name,
  dirty,
  audio,
  active,
  onHome,
  onMenuOpenChange,
  record,
  extra,
}: Props) {
  return (
    <>
      <button
        type="button"
        onClick={onHome}
        title={say("Main menu", "Menu principale")}
        aria-label={say("Main menu", "Menu principale")}
        className="flex shrink-0 cursor-pointer rounded-block focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Wordmark className="h-6 w-auto" />
      </button>
      <div className="shrink-0">
        <MenuBar menus={menus} onOpenChange={onMenuOpenChange} />
      </div>
      <p
        aria-label={say("Open patch", "Patch aperta")}
        title={dirty ? say(`${name}, not saved`, `${name}, non salvata`) : name}
        className="flex min-w-0 items-center gap-2 border-l border-line pl-4 text-[12.5px]"
      >
        <span className="truncate text-ink">{name}</span>
        {dirty && (
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-ink-faint">
            <span aria-hidden className="size-1.5 rounded-full bg-accent" />
            <span className="max-lg:sr-only">{say("not saved", "non salvata")}</span>
          </span>
        )}
      </p>
      <div className="ml-auto flex shrink-0 items-center gap-3">
        {record}
        <HeldNotes active={active} />
        {extra}
        {audio}
      </div>
    </>
  );
}

/** The way out of the immersive view, in the bar while it is on. */
export function ExitImmersive({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
    >
      {say("Leave the immersive view", "Esci dalla vista immersiva")}{" "}
      <kbd className="ml-1 text-ink-faint">Esc</kbd>
    </button>
  );
}

/**
 * In the bar while the user hears only part of the patch, so a silence is never a mystery: the
 * label opens the layers, the button brings the whole patch back.
 */
export function Isolating({
  onListenAll,
  onShow,
}: {
  onListenAll: () => void;
  onShow: () => void;
}) {
  return (
    <span className="flex items-center rounded-block border border-accent font-mono text-[11px] tracking-[0.06em] uppercase">
      <button
        type="button"
        onClick={onShow}
        title={say("Show the layers", "Mostra i livelli")}
        className="cursor-pointer px-2 py-1 text-accent hover:bg-panel-head"
      >
        {say("Listening to one part", "Ascolto isolato")}
      </button>
      <button
        type="button"
        onClick={onListenAll}
        className="cursor-pointer border-l border-accent px-2 py-1 text-ink-muted hover:bg-panel-head hover:text-ink"
      >
        {say("Listen to everything", "Ascolta tutto")}
      </button>
    </span>
  );
}
