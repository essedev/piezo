import type { Position } from "@engine/patch";
import { Menu } from "../../workspace/components/menu";
import { useConnectedClients } from "../hooks/use-connected-clients";
import { clientLabel, clientSite, type ConnectedClient } from "../lib/api";

interface Props {
  at: Position;
  onClose: () => void;
}

const DATE = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" });

// The MCP clients that can use the account, each with a way to cut it off at once.
export function ConnectedClientsMenu({ at, onClose }: Props) {
  const { list, error, revoking, revoke } = useConnectedClients();
  return (
    <Menu at={at} width={340} title="Client collegati" label="Client collegati" onClose={onClose}>
      <div className="max-h-[70vh] overflow-y-auto">
        {list === null && !error && <Note>Carico i client collegati…</Note>}
        {list?.length === 0 && (
          <Note>
            Nessun client collegato. Per collegarne uno, aggiungi al client MCP l'indirizzo{" "}
            <span className="font-mono text-ink">{window.location.origin}/mcp</span>.
          </Note>
        )}
        {list?.map((client) => (
          <Row
            key={client.grant_id}
            client={client}
            busy={revoking === client.grant_id}
            onRevoke={() => void revoke(client.grant_id)}
          />
        ))}
        {error && (
          <p role="alert" className="px-3 py-2.5 font-mono text-[11px] text-danger">
            {error}
          </p>
        )}
      </div>
    </Menu>
  );
}

function Row(props: { client: ConnectedClient; busy: boolean; onRevoke: () => void }) {
  const { client } = props;
  const site = clientSite(client);
  const writes = client.scopes.includes("patch:write");
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 px-3 py-2.5 last:border-b-0">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="truncate font-mono text-[11px] tracking-[0.06em] text-ink uppercase">
          {clientLabel(client)}
        </span>
        <span className="text-[12px] leading-snug text-ink-muted">
          {writes ? "Legge e modifica la patch" : "Legge la patch"}
          {site ? ` · ${site}` : " · nome non verificato"}
        </span>
        <span className="text-[11px] text-ink-faint">
          Ultimo accesso {DATE.format(new Date(client.last_issued_at))}
        </span>
      </div>
      <button
        type="button"
        disabled={props.busy}
        onClick={props.onRevoke}
        className="shrink-0 cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-danger uppercase hover:bg-panel-head disabled:cursor-default disabled:text-ink-faint"
      >
        {props.busy ? "Revoco…" : "Revoca"}
      </button>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="px-3 py-2.5 text-[12px] leading-snug text-ink-muted">{children}</p>;
}
