import { useState } from "react";
import { say } from "@engine/locale";
import type { User } from "../lib/api";
import { FirstAccountScreen } from "./first-account-screen";
import { LoginScreen } from "./login-screen";

interface Props {
  // The server has no account yet and lets the page create the first one.
  firstAccount: boolean;
  onLoggedIn: (user: User) => void;
}

/** What nobody-logged-in sees: the login, or the first account on a new installation. */
export function AccessScreen({ firstAccount, onLoggedIn }: Props) {
  const [closed, setClosed] = useState(false);
  if (firstAccount && !closed) {
    return <FirstAccountScreen onCreated={onLoggedIn} onClosed={() => setClosed(true)} />;
  }
  return (
    <LoginScreen
      intro={
        closed
          ? say(
              "The first account already exists: log in with it.",
              "Il primo account esiste già: entra con quello.",
            )
          : undefined
      }
      onLoggedIn={onLoggedIn}
    />
  );
}
