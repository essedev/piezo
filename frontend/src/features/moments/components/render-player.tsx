import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import { useListening } from "../hooks/listening";
import { renderAudioQuery, useRenderAudio } from "../hooks/use-render-audio";
import type { Playable } from "../lib/api";
import type { Slice } from "../lib/waveform";

interface Props {
  render: Playable;
  label: string;
  // The library row: a small button, the audio fetched only when asked for.
  compact?: boolean;
}

/** Play and stop a render, with its outline filling as it plays (the full player only). */
export function RenderPlayer({ render, label, compact = false }: Props) {
  const listening = useListening();
  const client = useQueryClient();
  const audio = useRenderAudio(render, !compact);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const playing = listening.playing === render.id;

  const toggle = async () => {
    if (playing) return listening.stop();
    setLoading(true);
    setFailed(null);
    try {
      const { buffer } = await client.ensureQueryData(renderAudioQuery(render));
      await listening.play(render, buffer);
    } catch (error) {
      setFailed(errorMessage(error));
    } finally {
      setLoading(false);
    }
  };
  const duration = render.frames / render.sample_rate;
  const button = (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={loading}
      aria-label={
        playing
          ? say(`Stop ${label}`, `Ferma ${label}`)
          : say(`Listen to ${label}`, `Ascolta ${label}`)
      }
      className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line-strong text-ink hover:border-ink-muted focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60"
    >
      {playing ? (
        <span aria-hidden className="size-2.5 bg-ink" />
      ) : (
        <svg aria-hidden viewBox="0 0 8 8" className="ml-0.5 size-2.5 fill-ink">
          <path d="M1 0l7 4-7 4z" />
        </svg>
      )}
    </button>
  );
  if (compact) return button;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
        {button}
        <Outline
          slices={audio.data?.slices ?? []}
          progress={playing ? listening.position / duration : 0}
        />
        <span className="shrink-0 font-mono text-[11px] text-ink-faint tabular-nums">
          {(playing ? listening.position : duration).toFixed(1)} s
        </span>
      </div>
      {(audio.isError || failed) && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Audio not available:", "Audio non disponibile:")}{" "}
          {failed ?? errorMessage(audio.error)}.
        </p>
      )}
      {listening.error && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Cannot play:", "Non riesco a suonare:")} {listening.error}.
        </p>
      )}
    </div>
  );
}

// Drawn to the loudest point of the render: a quiet render keeps its shape, and the measures
// say how loud it is.
function Outline({ slices, progress }: { slices: Slice[]; progress: number }) {
  const width = slices.length || 1;
  const played = Math.round(progress * width);
  const top = Math.max(0, ...slices.map((s) => Math.max(s.max, -s.min)));
  const scale = top > 0 ? 0.95 / top : 1;
  return (
    <svg
      role="img"
      aria-label={say("Render waveform", "Forma d'onda del render")}
      viewBox={`0 -1 ${width} 2`}
      preserveAspectRatio="none"
      className="h-12 min-w-0 flex-1 rounded-block bg-surface"
    >
      {slices.map((slice, i) => (
        <rect
          key={i}
          x={i + 0.15}
          width={0.7}
          y={-Math.max(slice.max * scale, 0.01)}
          height={Math.max((slice.max - slice.min) * scale, 0.02)}
          className={i < played ? "wave-played" : "wave-ahead"}
        />
      ))}
    </svg>
  );
}
