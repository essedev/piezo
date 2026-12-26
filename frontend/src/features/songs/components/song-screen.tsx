// A song in the page (docs/features/songs.md #The page (P5)): its timeline and the piano roll of
// the clip chosen, written by hand and saved at each change, played by the page's engine.
import { useEffect, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { songDuration } from "@engine/song";
import { formatNumber } from "../../../lib/locale";
import type { AudioEngine, SongPlayback } from "../../../audio/audio-engine";
import { errorMessage } from "../../../lib/api-client";
import { useListening } from "../../moments/hooks/listening";
import { SectionNote } from "../../home/components/section";
import { Logo, Message, ToolButton } from "../../workspace/components/chrome";
import { useSongEditor } from "../hooks/use-song";
import {
  addClip,
  removeClip,
  removeTrack,
  setClipBars,
  setClipLoop,
  setMuted,
  setTempo,
  toggleNote,
} from "../lib/edit";
import { prepareSong } from "../lib/song-player";
import { AddTrackDialog } from "./add-track-dialog";
import { PianoRoll } from "./piano-roll";
import { SongRender } from "./song-render";
import { Timeline, type ClipRef } from "./timeline";

interface Props {
  id: string;
  catalog: Catalog;
  audio: React.ReactNode;
  message: string | null;
  ensureEngine: () => Promise<AudioEngine | null>;
  onHome: () => void;
}

const seconds = (value: number) =>
  formatNumber(value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

/** A song, to write and play. */
export function SongScreen({ id, catalog, audio, message, ensureEngine, onHome }: Props) {
  const editor = useSongEditor(id);
  const { song } = editor;
  const [selected, setSelected] = useState<ClipRef | null>(null);
  const [adding, setAdding] = useState(false);
  const player = usePlayer(ensureEngine);
  const listening = useListening();

  const selectedTrack = selected ? song?.tracks.find((t) => t.id === selected.trackId) : undefined;
  const selectedClip = selected ? selectedTrack?.clips[selected.index] : undefined;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <header className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-1.5">
        <button
          type="button"
          onClick={onHome}
          aria-label={say("Main menu", "Menu principale")}
          className="flex cursor-pointer rounded-block focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Logo />
        </button>
        <span className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
          {say("Song", "Brano")}
        </span>
        <h1 className="truncate text-[13.5px] text-ink">{editor.title}</h1>
        <div className="ml-auto flex items-center gap-4">
          {audio}
          <ToolButton onClick={onHome}>{say("All songs", "Tutti i brani")}</ToolButton>
        </div>
      </header>
      {(message || player.error) && (
        <div className="border-b border-line bg-surface px-4 py-1.5">
          <Message
            text={
              message ??
              say(
                `The song does not play: ${player.error}.`,
                `Il brano non suona: ${player.error}.`,
              )
            }
          />
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6">
        {editor.query.isPending && (
          <SectionNote>{say("Loading the song…", "Carico il brano…")}</SectionNote>
        )}
        {editor.query.isError && !song && (
          <SectionNote error>
            {say("Song not available:", "Brano non disponibile:")}{" "}
            {errorMessage(editor.query.error)}.{" "}
            <button type="button" onClick={onHome} className="cursor-pointer underline">
              {say("Back to the menu", "Torna al menu")}
            </button>
          </SectionNote>
        )}
        {song && (
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                type="button"
                onClick={() =>
                  player.playing
                    ? player.stop()
                    : void player.play(prepareSong(song, catalog, 48000))
                }
                disabled={song.tracks.length === 0 || listening.playing !== null}
                className="cursor-pointer rounded-block border border-accent px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-accent hover:text-surface disabled:cursor-default disabled:border-line disabled:text-ink-faint disabled:hover:bg-transparent"
              >
                {player.playing ? say("Stop", "Ferma") : say("Play", "Suona")}
              </button>
              <span className="font-mono text-[11.5px] text-ink-muted">
                {seconds(player.position ?? 0)} / {seconds(songDuration(song))} s
              </span>
              <label className="flex items-center gap-1.5 text-[12px] text-ink-muted">
                Tempo
                <input
                  type="number"
                  min={20}
                  max={400}
                  value={song.tempo_bpm}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (value >= 20 && value <= 400) editor.edit((s) => setTempo(s, value));
                  }}
                  className="w-16 rounded-block border border-line-strong bg-surface px-1.5 py-0.5 text-[12.5px] text-ink"
                />
                BPM
              </label>
              <span className="text-[12px] text-ink-muted">
                {song.meter.beats}/{song.meter.unit}
              </span>
              <ToolButton onClick={() => setAdding(true)}>
                {say("Add track", "Aggiungi traccia")}
              </ToolButton>
              <span role="status" className="ml-auto text-[11.5px] text-ink-faint">
                {editor.failure
                  ? ""
                  : editor.saving
                    ? say("Saving…", "Salvo…")
                    : say("Saved", "Salvato")}
              </span>
            </div>
            {editor.failure && (
              <SectionNote error>
                {say("Changes not saved:", "Modifiche non salvate:")} {editor.failure}.{" "}
                <button type="button" onClick={editor.reload} className="cursor-pointer underline">
                  {say("Reload the song", "Ricarica il brano")}
                </button>
              </SectionNote>
            )}
            {editor.query.data && (
              <SongRender
                id={id}
                version={editor.query.data.version}
                disabled={
                  editor.saving || !!editor.failure || player.playing || !song.tracks.length
                }
                onReload={editor.reload}
              />
            )}
            <Timeline
              song={song}
              selected={selected}
              position={player.position}
              onSelect={setSelected}
              onAddClip={(trackId, beat) => {
                let index = -1;
                editor.edit((s) => {
                  const added = addClip(s, trackId, beat);
                  index = added.index;
                  return added.song;
                });
                if (index >= 0) setSelected({ trackId, index });
              }}
              onMute={(trackId, muted) => editor.edit((s) => setMuted(s, trackId, muted))}
              onRemoveTrack={(trackId) => {
                if (selected?.trackId === trackId) setSelected(null);
                editor.edit((s) => removeTrack(s, trackId));
              }}
            />
            {selected && selectedTrack && selectedClip ? (
              <PianoRoll
                key={`${selected.trackId}:${selected.index}`}
                song={song}
                trackName={selectedTrack.name}
                clip={selectedClip}
                onToggle={(beat, note) =>
                  editor.edit((s) => toggleNote(s, selected.trackId, selected.index, beat, note))
                }
                onBars={(bars) =>
                  editor.edit((s) => setClipBars(s, selected.trackId, selected.index, bars))
                }
                onLoop={(beats) =>
                  editor.edit((s) => setClipLoop(s, selected.trackId, selected.index, beats))
                }
                onRemove={() => {
                  editor.edit((s) => removeClip(s, selected.trackId, selected.index));
                  setSelected(null);
                }}
              />
            ) : (
              song.tracks.length > 0 && (
                <p className="text-[12.5px] text-ink-muted">
                  {say(
                    "Click a track to add a one bar clip, click a clip to write its notes.",
                    "Clic su una traccia per aggiungere una clip di una battuta, clic su una clip per scriverne le note.",
                  )}
                </p>
              )
            )}
          </>
        )}
      </main>
      {adding && song && (
        <AddTrackDialog
          catalog={catalog}
          onAdd={(change) => editor.edit(change)}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

// The song playing on the page's engine, and where it is, a frame at a time.
function usePlayer(ensureEngine: () => Promise<AudioEngine | null>) {
  const current = useRef<SongPlayback | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      setPosition(current.current?.position() ?? null);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  // Leaving the song stops it.
  useEffect(() => () => current.current?.stop(), []);

  const play = async (prepared: ReturnType<typeof prepareSong>) => {
    current.current?.stop();
    setError(null);
    try {
      const engine = await ensureEngine();
      if (!engine) return setError(say("the audio did not start", "l'audio non si è avviato"));
      const playback = await engine.playSong(prepared, (failure) => {
        if (current.current !== playback) return;
        current.current = null;
        setPlaying(false);
        setPosition(null);
        if (failure) setError(failure);
      });
      current.current = playback;
      setPlaying(true);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return {
    playing,
    position,
    error,
    play,
    stop: () => current.current?.stop(),
  };
}
