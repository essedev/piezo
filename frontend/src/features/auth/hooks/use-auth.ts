import { useCallback, useEffect, useState } from "react";
import { fetchMe, logout as logoutRequest, type User } from "../lib/api";

/** Who is using the page: still asking, nobody, someone, or the server failed to say. */
export type AuthState =
  | { status: "loading" }
  | { status: "anonymous" }
  | { status: "authenticated"; user: User; error: string | null }
  | { status: "error"; message: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Asks the server who is logged in when the page opens; the login screen and the logout
// entry move it from there.
export function useAuth() {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchMe()
      .then(
        (user) =>
          !cancelled &&
          setState(user ? { status: "authenticated", user, error: null } : { status: "anonymous" }),
      )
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
      setState({ status: "anonymous" });
    } catch (error) {
      setState((s) => (s.status === "authenticated" ? { ...s, error: message(error) } : s));
    }
  }, []);

  return { state, retry, signedIn, logout };
}
