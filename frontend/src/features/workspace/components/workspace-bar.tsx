import type { TopMenu } from "../lib/menu-model";
import { Wordmark } from "./chrome";
import { MenuBar } from "./menu-bar";

interface Props {
  menus: TopMenu[];
  name: string;
  dirty: boolean;
  audio: React.ReactNode;
  onHome: () => void;
  onMenuOpenChange: (open: boolean) => void;
  // Extra controls at the right end, before the audio (the way out of the immersive view).
  extra?: React.ReactNode;
}

/** The bar of the workspace: logo (to the main menu), menus, the patch's name, the audio. */
export function WorkspaceBar({
  menus,
  name,
  dirty,
  audio,
  onHome,
  onMenuOpenChange,
  extra,
}: Props) {
  return (
    <>
      <button
        type="button"
        onClick={onHome}
        title="Menu principale"
        aria-label="Menu principale"
        className="flex shrink-0 cursor-pointer rounded-block focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Wordmark className="h-6 w-auto" />
      </button>
      <MenuBar menus={menus} onOpenChange={onMenuOpenChange} />
      <p
        aria-label="Patch aperta"
        className="flex min-w-0 items-center gap-2 border-l border-line pl-4 text-[12.5px]"
      >
        <span className="truncate text-ink">{name}</span>
        {dirty && (
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-ink-faint">
            <span aria-hidden className="size-1.5 rounded-full bg-accent" />
            non salvata
          </span>
        )}
      </p>
      <div className="ml-auto flex items-center gap-3">
        {extra}
        {audio}
      </div>
    </>
  );
}
