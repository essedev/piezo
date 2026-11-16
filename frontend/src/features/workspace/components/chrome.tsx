// The small pieces the workspace bars and floating panels are made of.

export function Floating({ children }: { children: React.ReactNode }) {
  return (
    <div className="panel-in pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-block border border-line bg-panel/85 px-3 py-1.5 shadow-xl shadow-black/50 backdrop-blur">
      {children}
    </div>
  );
}

export function Logo() {
  return (
    <h1 className="flex items-center gap-2 font-mono text-sm font-semibold tracking-[0.04em]">
      <span className="size-2 bg-accent" aria-hidden />
      piezo
    </h1>
  );
}

export function Message({ text }: { text: string }) {
  return (
    <p role="status" className="font-mono text-[11px] text-danger">
      {text}
    </p>
  );
}

export function ToolButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
    />
  );
}

export function PrimaryButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-block border border-accent px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-accent hover:text-surface"
    >
      {children}
    </button>
  );
}
