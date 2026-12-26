import { useEffect, useRef } from "react";
import { say } from "@engine/locale";
import type { ModuleSpec } from "@engine/piezo_engine";
import { useDisplayReader } from "../hooks/use-display";

const HEIGHT = 96;
const SCOPE_POINTS = 256;
const SPECTRUM_FLOOR_DB = -96;
// Band edges of the spectrum, as the engine lays them: 20 Hz to 20 kHz, evenly in octaves.
const SPECTRUM_TICKS = [100, 1000, 10000];

interface Palette {
  a: string;
  b: string;
  grid: string;
  ink: string;
}

// The picture of a display module (Porthole, Rainbow), redrawn every frame from what the
// audio thread writes; a still grid and a hint while the audio is off.
export function ModuleDisplay({ moduleId, spec }: { moduleId: string; spec: ModuleSpec }) {
  const read = useDisplayReader();
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const style = getComputedStyle(element);
    const palette: Palette = {
      a: style.getPropertyValue("--color-signal-audio"),
      b: style.getPropertyValue("--color-signal-control"),
      grid: style.getPropertyValue("--color-line"),
      ink: style.getPropertyValue("--color-device-print"),
    };
    let frame = 0;
    const draw = () => {
      const scale = window.devicePixelRatio || 1;
      const width = element.clientWidth;
      if (element.width !== Math.round(width * scale)) {
        element.width = Math.round(width * scale);
        element.height = Math.round(HEIGHT * scale);
      }
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, HEIGHT);
      const data = read?.(moduleId) ?? null;
      if (spec.display === "scope") drawScope(context, width, data, palette);
      else drawSpectrum(context, width, data, palette);
      if (read) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [read, moduleId, spec.display]);

  return (
    <div className="module-display relative mx-3 mb-2 h-24 overflow-hidden rounded-[3px]">
      <canvas ref={canvas} className="block h-full w-full" aria-hidden />
      {!read && (
        <span className="absolute inset-0 flex items-center justify-center font-mono text-[9px] text-device-print">
          {say("Start the audio to see the signal", "Avvia l'audio per vedere il segnale")}
        </span>
      )}
    </div>
  );
}

function drawScope(
  context: CanvasRenderingContext2D,
  width: number,
  data: Float32Array | null,
  palette: Palette,
) {
  const middle = HEIGHT / 2;
  context.strokeStyle = palette.grid;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, middle);
  context.lineTo(width, middle);
  context.stroke();
  if (!data) return;
  const trace = (start: number, color: string) => {
    let silent = true;
    for (let i = 0; i < SCOPE_POINTS; i++) if (data[start + i] !== 0) silent = false;
    if (silent) return;
    context.strokeStyle = color;
    context.lineWidth = 1.5;
    context.beginPath();
    for (let i = 0; i < SCOPE_POINTS; i++) {
      const y = middle - Math.max(-1, Math.min(1, data[start + i])) * (middle - 4);
      const x = (i / (SCOPE_POINTS - 1)) * width;
      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  };
  trace(SCOPE_POINTS, palette.b);
  trace(0, palette.a);
  context.fillStyle = palette.ink;
  context.font = "9px 'Geist Mono Variable', monospace";
  context.fillText(`A ${data[2 * SCOPE_POINTS].toFixed(2)}`, 4, HEIGHT - 4);
  if (data[2 * SCOPE_POINTS + 1] > 0) {
    context.fillText(`B ${data[2 * SCOPE_POINTS + 1].toFixed(2)}`, 56, HEIGHT - 4);
  }
}

function drawSpectrum(
  context: CanvasRenderingContext2D,
  width: number,
  data: Float32Array | null,
  palette: Palette,
) {
  const x = (hz: number) => (Math.log(hz / 20) / Math.log(1000)) * width;
  context.strokeStyle = palette.grid;
  context.lineWidth = 1;
  context.fillStyle = palette.ink;
  context.font = "8px 'Geist Mono Variable', monospace";
  for (const hz of SPECTRUM_TICKS) {
    context.beginPath();
    context.moveTo(x(hz), 0);
    context.lineTo(x(hz), HEIGHT);
    context.stroke();
    context.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x(hz) + 2, 9);
  }
  if (!data) return;
  const bands = data.length;
  const bar = width / bands;
  context.fillStyle = palette.a;
  for (let band = 0; band < bands; band++) {
    const level = Math.max(0, Math.min(1, 1 - data[band] / SPECTRUM_FLOOR_DB));
    const height = level * HEIGHT;
    context.fillRect(band * bar, HEIGHT - height, Math.max(1, bar - 0.5), height);
  }
}
