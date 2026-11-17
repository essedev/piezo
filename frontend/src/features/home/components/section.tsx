/** A block of the main menu: a short title (with a count), then its content on a panel. */
export function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <header className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
          {title}
          {count !== undefined && <span className="ml-2 text-ink-muted">{count}</span>}
        </h2>
        {action}
      </header>
      <div className="overflow-hidden rounded-block border border-line bg-panel">{children}</div>
    </section>
  );
}

/** A line inside a section: loading, empty or error. */
export function SectionNote({ error, children }: { error?: boolean; children: React.ReactNode }) {
  return (
    <p
      role={error ? "alert" : undefined}
      className={`px-4 py-3 text-[12.5px] leading-relaxed ${error ? "text-danger" : "text-ink-muted"}`}
    >
      {children}
    </p>
  );
}
