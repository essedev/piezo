import { useState } from "react";
import { say } from "@engine/locale";
import { login, type User } from "../lib/api";
import { AccessField, AccessForm } from "./access-form";

interface Props {
  // Why the login is here instead of what the user was doing.
  intro?: string;
  onLoggedIn: (user: User) => void;
}

// Registration is closed: email and password of an account that exists already.
export function LoginScreen({ intro, onLoggedIn }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = async () => {
    const result = await login(email, password);
    if (result.ok) {
      onLoggedIn(result.user);
      return null;
    }
    setPassword("");
    return result.message;
  };

  return (
    <AccessForm
      label={say("Login", "Accesso")}
      intro={intro}
      submit={say("Log in", "Entra")}
      busyLabel={say("Logging in…", "Entro…")}
      onSubmit={submit}
    >
      <AccessField
        label="Email"
        type="email"
        name="email"
        autoComplete="username"
        autoFocus
        value={email}
        onChange={setEmail}
      />
      <AccessField
        label="Password"
        type="password"
        name="password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
      />
    </AccessForm>
  );
}
