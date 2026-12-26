import { useState } from "react";
import { chooseLocaleForAccount } from "../../../lib/locale";
import { LanguageChoice } from "../../preferences/components/language-choice";
import { Logo } from "../../workspace/components/chrome";

interface Props {
  // The accessible name of the form.
  label: string;
  // A line under the logo: what this form is for, when it is not plain.
  intro?: string;
  submit: string;
  busyLabel: string;
  /** Sends the form; a message keeps it open and is shown, null means it went through. */
  onSubmit: () => Promise<string | null>;
  children: React.ReactNode;
}

/** The panel of the page before anyone is in: the login and the first account share it. */
export function AccessForm({ label, intro, submit, busyLabel, onSubmit, children }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const message = await onSubmit();
    setBusy(false);
    setError(message);
  };

  return (
    <main className="flex h-screen items-center justify-center p-6">
      <form
        onSubmit={(event) => void send(event)}
        aria-label={label}
        className="panel-in flex w-full max-w-xs flex-col gap-4 rounded-block border border-line bg-panel p-6 shadow-2xl shadow-black/60"
      >
        <Logo className="h-10" />
        {intro && <p className="text-[12.5px] leading-relaxed text-ink-muted">{intro}</p>}
        {children}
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
          {busy ? busyLabel : submit}
        </button>
        <LanguageChoice onChoose={chooseLocaleForAccount} />
      </form>
    </main>
  );
}

interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label: string;
  onChange: (value: string) => void;
}

/** A labelled input of the access form; every one of them is required. */
export function AccessField({ label, onChange, ...input }: FieldProps) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
        {label}
      </span>
      <input
        required
        {...input}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-block border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-accent"
      />
    </label>
  );
}
