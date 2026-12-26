import { useState } from "react";
import { createFirstAccount, MIN_PASSWORD_LENGTH, type User } from "../lib/api";
import { AccessField, AccessForm } from "./access-form";

interface Props {
  onCreated: (user: User) => void;
  // Someone else created it in the meantime: registration is closed.
  onClosed: () => void;
}

/** A piezo just installed, without accounts: whoever opens it creates the first one. */
export function FirstAccountScreen({ onCreated, onClosed }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");

  const submit = async () => {
    if (password !== repeated) return "Le due password non coincidono.";
    const result = await createFirstAccount({ display_name: name, email, password });
    if (result.ok) {
      onCreated(result.user);
      return null;
    }
    if (result.closed) onClosed();
    return result.message;
  };

  return (
    <AccessForm
      label="Primo account"
      intro="Questo piezo non ha ancora un account. Crea il tuo: è il primo e l'unico che si crea da qui."
      submit="Crea l'account"
      busyLabel="Creo l'account…"
      onSubmit={submit}
    >
      <AccessField
        label="Nome"
        name="name"
        autoComplete="name"
        autoFocus
        maxLength={200}
        value={name}
        onChange={setName}
      />
      <AccessField
        label="Email"
        type="email"
        name="email"
        autoComplete="username"
        value={email}
        onChange={setEmail}
      />
      <AccessField
        label={`Password, almeno ${MIN_PASSWORD_LENGTH} caratteri`}
        type="password"
        name="password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        value={password}
        onChange={setPassword}
      />
      <AccessField
        label="Ripeti la password"
        type="password"
        name="password-repeated"
        autoComplete="new-password"
        value={repeated}
        onChange={setRepeated}
      />
    </AccessForm>
  );
}
