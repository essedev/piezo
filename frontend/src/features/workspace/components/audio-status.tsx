import { useEffect, useId, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { AudioEngine } from "../../../audio/audio-engine";
import { AudioDetails } from "../../engine/components/audio-details";
import { MiniLevelMeter } from "../../engine/components/level-meter";
import type { EngineHealth } from "../../engine/hooks/use-engine-health";
import type { AudioStatus as Status, AudioTone } from "../../engine/lib/audio-status";
import type { MidiState } from "../../input/hooks/use-midi-input";

interface Props {
  status: Status;
  engine: AudioEngine | null;
  health: EngineHealth | null;
  midi: MidiState;
  error: string | null;
}

const DOT: Record<AudioTone, string> = {
  idle: "bg-ink-faint",
  ok: "bg-ok",
  warn: "bg-warn",
  danger: "bg-danger",
};

/**
 * The audio at a glance (a slim level and a status dot) and, on click, the panel with the
 * details. The panel closes on Esc (the focus goes back to the button), on a click elsewhere and
 * when the focus leaves it; keys pressed in it still play notes.
 */
export function AudioStatus({ status, engine, health, midi, error }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const name = say(`Audio status: ${status.label}`, `Stato dell'audio: ${status.label}`);
  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Esc here closes the panel only: it must not leave the immersive view or close Studio.
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={name}
        title={name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-7 cursor-pointer items-center gap-2 rounded-block px-2 hover:bg-panel-head focus-visible:outline-1 focus-visible:outline-accent ${
          open ? "bg-panel-head" : ""
        }`}
      >
        {engine && <MiniLevelMeter engine={engine} />}
        <span aria-hidden className={`size-2 rounded-full ${DOT[status.tone]}`} />
        {status.tone === "danger" && (
          <span className="font-mono text-[11px] text-danger">{say("Error", "Errore")}</span>
        )}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Audio"
          tabIndex={-1}
          className="panel-in absolute top-full right-0 z-50 mt-1 flex w-72 flex-col gap-3 rounded-block border border-line bg-panel/95 p-4 shadow-2xl shadow-black/60 backdrop-blur focus:outline-none"
        >
          <h2 className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
            Audio
          </h2>
          <AudioDetails engine={engine} health={health} midi={midi} error={error} />
        </div>
      )}
    </div>
  );
}
