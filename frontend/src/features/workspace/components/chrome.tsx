// The small pieces the workspace bars and floating panels are made of.

export function Floating({ children }: { children: React.ReactNode }) {
  return (
    <div className="panel-in pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-block border border-line bg-panel/85 px-3 py-1.5 shadow-xl shadow-black/50 backdrop-blur">
      {children}
    </div>
  );
}

export function Logo({ className = "h-6" }: { className?: string }) {
  return (
    <h1 className="flex">
      <Wordmark className={`w-auto ${className}`} />
    </h1>
  );
}

/**
 * The wordmark: the p is a patch cable that drops into its plug, the rest of the name is the same
 * wire in ink. Monoline on a 40-unit x-height, bowls of radius 20, one stroke weight for cable and
 * letters. The favicon (public/favicon.svg) is the same p, heavier, alone.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="2 16 237 100" role="img" aria-label="piezo" className={className}>
      <g fill="none" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round">
        <path className="stroke-cable-0" d="M10 92V60a20 20 0 1 1 40 0 20 20 0 0 1-38.8 6.8" />
        <path
          className="stroke-ink"
          d="M68 40v40M86 60h40a20 20 0 1 0-4.68 12.86M144 40h32l-32 40h32"
        />
        <circle className="stroke-ink" cx={214} cy={60} r={20} />
      </g>
      <circle className="fill-ink" cx={68} cy={22} r={5.6} />
      {/* The plug: body with a grip line, then the sleeve with the cut between tip and ring. */}
      <rect className="fill-ink-muted" x={2.5} y={90} width={15} height={14} rx={2.5} />
      <rect className="fill-panel" x={2.5} y={94} width={15} height={1.6} opacity={0.55} />
      <rect className="fill-ink-faint" x={7.4} y={104} width={5.2} height={11} rx={1.2} />
      <rect className="fill-panel" x={7.4} y={109.5} width={5.2} height={1.3} />
    </svg>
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
