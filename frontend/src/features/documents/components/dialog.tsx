import { useEffect, useRef } from "react";

interface Props {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * A modal dialog on the native <dialog>: focus stays inside, Esc and a click on the backdrop
 * close it. Keys pressed inside never reach the page's own shortcuts (notes, Esc for the
 * immersive view).
 */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => event.target === ref.current && onClose()}
      className="panel-in m-auto w-[min(26rem,calc(100vw-2rem))] rounded-block border border-line bg-panel p-0 text-ink shadow-2xl shadow-black/60"
    >
      <p className="border-b border-line px-4 py-2.5 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
        {title}
      </p>
      <div className="flex flex-col gap-4 p-4">{children}</div>
    </dialog>
  );
}

/** A row of dialog buttons, the main one last. */
export function DialogButtons({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2">{children}</div>;
}

/** A dialog button: quiet, main (accent) or danger. */
export function DialogButton({
  tone = "quiet",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "quiet" | "main" | "danger" }) {
  const tones = {
    quiet: "border-line-strong text-ink-muted hover:border-ink-muted hover:text-ink",
    main: "border-accent text-accent hover:bg-accent hover:text-surface",
    danger: "border-danger text-danger hover:bg-danger hover:text-surface",
  };
  return (
    <button
      type="button"
      {...props}
      className={`cursor-pointer rounded-block border px-3 py-1.5 font-mono text-[11px] tracking-[0.06em] uppercase focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:border-line disabled:bg-transparent disabled:text-ink-faint ${tones[tone]}`}
    />
  );
}
