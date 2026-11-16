import { useCallback, useEffect, useState } from "react";
import { approveRequest, denyRequest, fetchConsentRequest, type ConsentRequest } from "../lib/api";

/** The consent screen's request: loading, shown, being decided, sent back, or failed. */
export type ConsentState =
  | { status: "loading" }
  | { status: "ready"; request: ConsentRequest; busy: boolean; error: string | null }
  | { status: "leaving" }
  | { status: "error"; message: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Loads a pending authorization request; approving or refusing sends the browser back to the
// client, so the page leaves piezo once the server has decided.
export function useConsent(requestId: string) {
  const [state, setState] = useState<ConsentState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetchConsentRequest(requestId)
      .then((request) => {
        if (!cancelled) setState({ status: "ready", request, busy: false, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "error", message: message(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  const decide = useCallback(async (decision: () => Promise<string>) => {
    setState((s) => (s.status === "ready" ? { ...s, busy: true, error: null } : s));
    try {
      const target = await decision();
      setState({ status: "leaving" });
      window.location.assign(target);
    } catch (error) {
      setState((s) => (s.status === "ready" ? { ...s, busy: false, error: message(error) } : s));
    }
  }, []);

  const approve = useCallback(
    (scopes: string[]) => decide(() => approveRequest(requestId, scopes)),
    [decide, requestId],
  );
  const deny = useCallback(() => decide(() => denyRequest(requestId)), [decide, requestId]);

  return { state, approve, deny };
}
