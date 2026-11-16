import { useCallback, useEffect, useState } from "react";
import { fetchConnectedClients, revokeConnectedClient, type ConnectedClient } from "../lib/api";

/** The connected clients as the panel sees them: the list once loaded, and the last error. */
export interface ConnectedClientsState {
  list: ConnectedClient[] | null;
  error: string | null;
  revoking: string | null;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Asked when the panel opens: the list changes from outside the page (a client connects from
// a terminal), so it is never kept between openings.
export function useConnectedClients() {
  const [state, setState] = useState<ConnectedClientsState>({
    list: null,
    error: null,
    revoking: null,
  });

  useEffect(() => {
    let cancelled = false;
    fetchConnectedClients()
      .then((list) => !cancelled && setState({ list, error: null, revoking: null }))
      .catch((error: unknown) => !cancelled && setState((s) => ({ ...s, error: message(error) })));
    return () => {
      cancelled = true;
    };
  }, []);

  const revoke = useCallback(async (grantId: string) => {
    setState((s) => ({ ...s, revoking: grantId, error: null }));
    try {
      await revokeConnectedClient(grantId);
      setState((s) => ({
        list: s.list?.filter((c) => c.grant_id !== grantId) ?? null,
        error: null,
        revoking: null,
      }));
    } catch (error) {
      setState((s) => ({ ...s, error: message(error), revoking: null }));
    }
  }, []);

  return { ...state, revoke };
}
