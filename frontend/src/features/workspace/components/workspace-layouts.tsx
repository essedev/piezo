import type { ReactNode } from "react";
import type { Position } from "@engine/patch";
import { Floating, Logo, Message, ToolButton } from "./chrome";

interface Slots {
  canvas: ReactNode;
  tools: ReactNode;
  audio: ReactNode;
  study: ReactNode;
  hints: ReactNode;
  message: string | null;
}

interface ImmersiveProps extends Slots {
  idle: boolean;
  playing: boolean; // notes held right now keep the hints visible
  // The catalog menu, opened under the "+ Modulo" button.
  onModuleMenu: (at: Position) => void;
}

// The canvas fills the screen and the controls float over it, fading when you play.
export function ImmersiveLayout({
  canvas,
  tools,
  audio,
  study,
  hints,
  message,
  idle,
  playing,
  onModuleMenu,
}: ImmersiveProps) {
  return (
    <>
      {canvas}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 transition-opacity duration-500 ${
          idle ? "opacity-0" : "opacity-100"
        }`}
      >
        <Floating>
          <Logo />
          <div className="flex gap-0.5">{tools}</div>
          <ToolButton
            onClick={(event) => {
              const r = event.currentTarget.getBoundingClientRect();
              onModuleMenu({ x: r.left, y: r.bottom + 6 });
            }}
          >
            + Modulo
          </ToolButton>
        </Floating>
        <Floating>{audio}</Floating>
      </div>
      {study && (
        <div className="absolute top-16 right-3 bottom-16 flex overflow-hidden rounded-block border border-line shadow-2xl shadow-black/60">
          {study}
        </div>
      )}
      {message && (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center">
          <Floating>
            <Message text={message} />
          </Floating>
        </div>
      )}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 transition-opacity duration-500 ${
          idle && !playing ? "opacity-0" : "opacity-100"
        }`}
      >
        <Floating>{hints}</Floating>
      </div>
    </>
  );
}

// Bars above and below, the palette on the left and the study panel on the right.
export function ClassicLayout({
  canvas,
  tools,
  audio,
  study,
  hints,
  message,
  palette,
}: Slots & { palette: ReactNode }) {
  return (
    <>
      <header className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-1.5">
        <Logo />
        <div className="flex gap-1">{tools}</div>
        <div className="ml-auto">{audio}</div>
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
    </>
  );
}
