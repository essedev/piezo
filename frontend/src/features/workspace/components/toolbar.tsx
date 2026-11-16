import type { Position } from "@engine/patch";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { downloadPatch } from "../../patch/lib/storage";
import { ToolButton } from "./chrome";

interface Props {
  session: PatchSession;
  immersive: boolean;
  onToggleImmersive: () => void;
  onImport: () => void;
  // Where the templates menu opens: just under its button.
  onTemplates: (at: Position) => void;
}

export function Toolbar({ session, immersive, onToggleImmersive, onImport, onTemplates }: Props) {
  return (
    <>
      <ToolButton onClick={session.undo} disabled={!session.canUndo} title="Annulla (Cmd+Z)">
        Annulla
      </ToolButton>
      <ToolButton onClick={session.redo} disabled={!session.canRedo} title="Ripeti (Cmd+Shift+Z)">
        Ripeti
      </ToolButton>
      <ToolButton onClick={() => downloadPatch(session.patch)}>Esporta</ToolButton>
      <ToolButton onClick={onImport}>Importa</ToolButton>
      <ToolButton
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect();
          onTemplates({ x: r.left, y: r.bottom + 6 });
        }}
      >
        Modelli
      </ToolButton>
      <ToolButton
        onClick={onToggleImmersive}
        title={immersive ? "Torna alla vista classica (Esc o I)" : "Passa alla vista immersiva (I)"}
      >
        {immersive ? "Vista classica" : "Vista immersiva"}
      </ToolButton>
    </>
  );
}
