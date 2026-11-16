import type { Position } from "@engine/patch";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { downloadPatch } from "../../patch/lib/storage";
import { ToolButton } from "./chrome";
import type { Account } from "./workspace";

interface Props {
  session: PatchSession;
  immersive: boolean;
  onToggleImmersive: () => void;
  onImport: () => void;
  // Where the templates menu opens: just under its button.
  onTemplates: (at: Position) => void;
  // The connected MCP clients, under their button.
  onClients: (at: Position) => void;
  account: Account;
}

export function Toolbar(props: Props) {
  const { session, immersive, onToggleImmersive, onImport, onTemplates, onClients, account } =
    props;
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
      <ToolButton
        title="I client MCP che possono usare il tuo account"
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect();
          onClients({ x: r.left, y: r.bottom + 6 });
        }}
      >
        Client
      </ToolButton>
      <ToolButton onClick={account.onLogout} title={`Esci da ${account.user.email}`}>
        Esci
      </ToolButton>
    </>
  );
}
