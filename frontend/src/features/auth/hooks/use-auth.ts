import { useCallback, useEffect, useState } from "react";
import { fetchFirstAccountOpen, fetchMe, logout as logoutRequest, type User } from "../lib/api";

/** Who is using the page: still asking, nobody, someone, or the server failed to say. */
export type AuthState =
  | { status: "loading" }
  // firstAccount: the server has no account yet, and the page may create the first one.
  | { status: "anonymous"; firstAccount: boolean }
  | { status: "authenticated"; user: User; error: string | null }
  | { status: "error"; message: string };

async function whoIsThere(): Promise<AuthState> {
  const user = await fetchMe();
  if (user) return { status: "authenticated", user, error: null };
  return { status: "anonymous", firstAccount: await fetchFirstAccountOpen() };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Asks the server who is logged in when the page opens; the login screen and the logout
// entry move it from there.
export function useAuth() {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    whoIsThere()
      .then((found) => !cancelled && setState(found))
      .catch(
        (error: unknown) => !cancelled && setState({ status: "error", message: message(error) }),
      );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const signedIn = useCallback(
    (user: User) => setState({ status: "authenticated", user, error: null }),
    [],
  );

  // Leaves the workspace only once the server has revoked the session: otherwise a reload
  // would bring the user back in while the page said they were out.
  const logout = useCallback(async () => {
    try {
      await logoutRequest();
      setState({ status: "anonymous", firstAccount: false });
    } catch (error) {
      setState((s) => (s.status === "authenticated" ? { ...s, error: message(error) } : s));
    }
  }, []);

  return { state, retry, signedIn, logout };
}
