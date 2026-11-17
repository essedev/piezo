import type { ReactNode } from "react";
import { Message } from "./chrome";
import { ImmersiveHint } from "./immersive-hint";

interface Slots {
  canvas: ReactNode;
  // The content of the workspace bar: logo, menus, name, audio.
  bar: ReactNode;
  study: ReactNode;
  message: string | null;
  // Notices, the help panel: whatever floats over the canvas.
  overlays: ReactNode;
}

interface ImmersiveProps extends Slots {
  // The bar is called up (pointer at the top edge, a menu open, focus in it, the help panel).
  showBar: boolean;
  onBarFocus: (inside: boolean) => void;
}

/**
 * Only devices and cables at rest: the bar slides in from the top edge on demand, the study
 * panel opens on request, and problems show as one quiet line.
 */
export function ImmersiveLayout(props: ImmersiveProps) {
  const { canvas, bar, study, message, overlays, showBar, onBarFocus } = props;
  return (
    <>
      {canvas}
      <div
        data-revealed={showBar}
        onFocus={() => onBarFocus(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onBarFocus(false);
        }}
        className={`reveal reveal-top absolute inset-x-0 top-0 z-30 p-2 ${showBar ? "" : "reveal-hidden"}`}
      >
        <header className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 rounded-block border border-line bg-panel/90 px-3 py-1 shadow-xl shadow-black/50 backdrop-blur">
          {bar}
        </header>
      </div>
      {message && !showBar && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-20 mx-auto w-fit rounded-block bg-surface/70 px-3 py-1 backdrop-blur-sm">
          <Message text={message} />
        </div>
      )}
      {study && (
        <div className="absolute top-16 right-3 bottom-16 z-20 flex overflow-hidden rounded-block border border-line shadow-2xl shadow-black/60">
          {study}
        </div>
      )}
      <ImmersiveHint />
      {overlays}
    </>
  );
}

/** Bar above, hints below, the palette on the left and the study panel on the right. */
export function ClassicLayout({
  canvas,
  bar,
  study,
  message,
  overlays,
  palette,
  hints,
}: Slots & { palette: ReactNode; hints: ReactNode }) {
  return (
    <>
      <header className="relative z-30 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-4 py-1">
        {bar}
      </header>
      {message && (
        <div className="border-b border-line bg-surface px-4 py-1.5">
          <Message text={message} />
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {palette}
        {canvas}
        {study}
      </div>
      <footer className="border-t border-line bg-panel px-4 py-1.5">{hints}</footer>
      {overlays}
    </>
  );
}
