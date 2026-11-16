import { useState } from "react";
import { Logo } from "../../workspace/components/chrome";
import { login, type User } from "../lib/api";

interface Props {
  onLoggedIn: (user: User) => void;
}

// Registration is closed: email and password of an account created with the CLI.
export function LoginScreen({ onLoggedIn }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await login(email, password);
    setBusy(false);
    if (result.ok) onLoggedIn(result.user);
    else {
      setError(result.message);
      setPassword("");
    }
  };

  return (
    <main className="flex h-screen items-center justify-center p-6">
      <form
        onSubmit={(event) => void submit(event)}
        aria-label="Accesso"
        className="panel-in flex w-full max-w-xs flex-col gap-4 rounded-block border border-line bg-panel p-6 shadow-2xl shadow-black/60"
      >
        <Logo className="h-10" />
        <Field label="Email">
          <input
            type="email"
            name="email"
            autoComplete="username"
            autoFocus
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClass}
          />
        </Field>
        {error && (
          <p role="alert" className="font-mono text-[11px] leading-snug text-danger">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="cursor-pointer rounded-block border border-accent px-3 py-1.5 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-accent hover:text-surface disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-accent"
        >
          {busy ? "Entro…" : "Entra"}
        </button>
      </form>
    </main>
  );
}

const inputClass =
  "rounded-block border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-accent";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
        {label}
      </span>
      {children}
    </label>
  );
}
