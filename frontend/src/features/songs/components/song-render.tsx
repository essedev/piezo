import { useState } from "react";
import { say } from "@engine/locale";
import { ApiError, errorMessage } from "../../../lib/api-client";
import { RenderPlayer } from "../../moments/components/render-player";
import { useRender } from "../hooks/use-render";
import { downloads, rendersPath, running, stale } from "../lib/render";

interface Props {
  id: string;
  version: number;
  disabled?: boolean;
  onReload?: () => void;
  // Draft cards already have a player for the latest finished render.
  playerRenderId?: string;
}

export function SongRender({ id, version, disabled, onReload, playerRenderId }: Props) {
  const [loop, setLoop] = useState(false);
  const [stems, setStems] = useState(false);
  const { query, start } = useRender(id, version, loop);
  const job = query.data;
  const busy = start.isPending || (running(job) && !query.isError);
  const conflict = start.error instanceof ApiError && start.error.status === 409;
  const behind = job && stale(job, version);
  const files =
    job && !disabled && !query.isError ? downloads(job, version, query.dataUpdatedAt) : [];
  const base = job ? `${rendersPath(id)}/${job.id}` : "";
  const ready = files.length > 0;
  const current = ready && job?.wav && (!stems || files.some((file) => file.path === "stems.zip"));

  return (
    <section
      aria-label={say("Export audio", "Esporta audio")}
      className="flex flex-col gap-2 rounded-block border border-line bg-surface p-3 text-[12px] text-ink-muted"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="font-mono text-[11px] tracking-[0.08em] text-ink uppercase">
          {say("Export audio", "Esporta audio")}
        </h3>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            className="cursor-pointer accent-accent"
            checked={loop}
            disabled={busy}
            onChange={(event) => {
              start.reset();
              setLoop(event.target.checked);
            }}
          />
          {say("Seamless loop", "Loop continuo")}
        </label>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            className="cursor-pointer accent-accent"
            checked={stems}
            disabled={busy}
            onChange={(event) => setStems(event.target.checked)}
          />
          {say("Separate tracks", "Tracce separate")}
        </label>
        <button
          type="button"
          disabled={disabled || busy || query.isPending || current}
          onClick={() => start.mutate(stems)}
          className="cursor-pointer rounded-block border border-accent px-3 py-1 text-accent hover:bg-accent hover:text-surface disabled:cursor-default disabled:border-line disabled:text-ink-faint disabled:hover:bg-transparent"
        >
          {busy
            ? say("In progress…", "In corso…")
            : current
              ? say("Ready", "Pronto")
              : loop
                ? say("Make loop", "Crea loop")
                : say("Render", "Crea render")}
        </button>
      </div>
      {query.isPending && <p role="status">{say("Looking for renders…", "Cerco i render…")}</p>}
      {busy && (
        <div role="status" className="flex items-center gap-3">
          {start.isPending ? (
            say("Starting the render…", "Avvio il render…")
          ) : job?.status === "queued" ? (
            say("Queued", "In coda")
          ) : (
            <>
              <progress
                max={1}
                value={job?.progress}
                aria-label={say("Render progress", "Avanzamento del render")}
                className="accent-accent"
              />
              {say("Render at", "Render al")} {Math.round((job?.progress ?? 0) * 100)}%
            </>
          )}
        </div>
      )}
      {query.isError && (
        <p role="alert" className="text-danger">
          {say("Render not available.", "Render non disponibile.")} {errorMessage(query.error)}{" "}
          <button
            type="button"
            className="cursor-pointer underline"
            onClick={() => void query.refetch()}
          >
            {say("Try again", "Riprova")}
          </button>
        </p>
      )}
      {start.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(start.error)}
        </p>
      )}
      {!busy && job?.status === "failed" && (
        <p role="alert" className="text-danger">
          {say("Render failed.", "Render fallito.")} {job.error}
        </p>
      )}
      {behind && (
        <p role="status">
          {say("The render is of version", "Il render è della versione")} {job.song_version}
          {say(". The song is at version", ". Il brano è alla versione")}{" "}
          {Math.max(version, job.current_version)}.
        </p>
      )}
      {onReload && !disabled && (conflict || (job && job.current_version > version)) && (
        <button
          type="button"
          className="cursor-pointer self-start underline"
          onClick={() => {
            start.reset();
            onReload();
          }}
        >
          {say("Reload the song", "Ricarica il brano")}
        </button>
      )}
      {ready && job && !busy && (
        <>
          {job.id !== playerRenderId && (
            <RenderPlayer
              key={job.id}
              label={loop ? say("the loop", "il loop") : say("the render", "il render")}
              render={{
                id: job.id,
                frames: job.frames,
                sample_rate: 48000,
                audio_url: `${base}/audio`,
              }}
            />
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{loop ? "Loop" : "Mix"} · 48 kHz</span>
            {files.map(({ path, label }) => (
              <a
                key={path}
                href={`${base}/download/${path}`}
                download
                className="cursor-pointer text-accent underline underline-offset-2"
              >
                {label}
              </a>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
