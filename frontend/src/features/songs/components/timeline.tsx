// The song laid out in time (docs/features/songs.md #The page (P5)): a row per track with its clips
// and their notes, its curves and its scene events over a ruler of bars, and the playhead.
import { say } from "@engine/locale";
import { barBeats, playedNotes, type Song, type SongTrack } from "@engine/song";
import { BEAT_PX, shownBeats } from "../lib/layout";

const ROW_PX = 64;
const HEAD_PX = 168;

/** A clip on the timeline: its track and its index there. */
export interface ClipRef {
  trackId: string;
  index: number;
}

interface Props {
  song: Song;
  selected: ClipRef | null;
  // Where the playhead is, in seconds; null while the song does not play.
  position: number | null;
  onSelect: (clip: ClipRef) => void;
  onAddClip: (trackId: string, beat: number) => void;
  onMute: (trackId: string, muted: boolean) => void;
  onRemoveTrack: (trackId: string) => void;
}

/** The timeline of a song. */
export function Timeline(props: Props) {
  const { song } = props;
  const beats = shownBeats(song);
  const bar = barBeats(song);
  const width = beats * BEAT_PX;
  const playhead = props.position === null ? null : (props.position * song.tempo_bpm) / 60;
  return (
    <div className="overflow-x-auto rounded-block border border-line bg-panel">
      <div style={{ minWidth: HEAD_PX + width }} className="relative">
        <div className="flex border-b border-line">
          <div style={{ width: HEAD_PX }} className="shrink-0 border-r border-line" />
          <div className="relative h-6 flex-1" style={{ minWidth: width }}>
            {Array.from({ length: beats / bar }, (_, n) => (
              <span
                key={n}
                style={{ left: n * bar * BEAT_PX }}
                className="absolute top-1 pl-1 font-mono text-[10px] text-ink-faint"
              >
                {n + 1}
              </span>
            ))}
          </div>
        </div>
        {song.tracks.length === 0 && (
          <p className="px-4 py-6 text-[12.5px] text-ink-muted">
            {say(
              "The song has no tracks: add one from a saved patch.",
              "Il brano non ha tracce: aggiungine una da una patch salvata.",
            )}
          </p>
        )}
        {song.tracks.map((track) => (
          <TrackRow key={track.id} {...props} track={track} width={width} bar={bar} />
        ))}
        {playhead !== null && (
          <div
            aria-hidden
            style={{ left: HEAD_PX + playhead * BEAT_PX }}
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-accent"
          />
        )}
      </div>
    </div>
  );
}

function TrackRow(props: Props & { track: SongTrack; width: number; bar: number }) {
  const { track, width, bar } = props;
  return (
    <div className="flex border-b border-line/60" style={{ height: ROW_PX }}>
      <div
        style={{ width: HEAD_PX }}
        className="flex shrink-0 items-center gap-1.5 border-r border-line px-2"
      >
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink" title={track.name}>
          {track.name}
        </span>
        <button
          type="button"
          aria-pressed={track.muted}
          aria-label={
            track.muted
              ? say(`Unmute ${track.name}`, `Riaccendi ${track.name}`)
              : say(`Mute ${track.name}`, `Silenzia ${track.name}`)
          }
          onClick={() => props.onMute(track.id, !track.muted)}
          className={`cursor-pointer rounded-block border px-1.5 font-mono text-[10px] ${
            track.muted ? "border-danger text-danger" : "border-line text-ink-muted hover:text-ink"
          }`}
        >
          M
        </button>
        <button
          type="button"
          aria-label={say(`Remove the track ${track.name}`, `Togli la traccia ${track.name}`)}
          onClick={() => props.onRemoveTrack(track.id)}
          className="cursor-pointer rounded-block px-1 text-[13px] text-ink-faint hover:text-danger"
        >
          ×
        </button>
      </div>
      <div
        role="group"
        aria-label={say(`Track ${track.name}`, `Traccia ${track.name}`)}
        className={`relative flex-1 cursor-copy ${track.muted ? "bg-surface" : ""}`}
        style={{ minWidth: width }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
          props.onAddClip(track.id, x / BEAT_PX);
        }}
      >
        {Array.from({ length: width / (bar * BEAT_PX) }, (_, n) => (
          <span
            key={n}
            aria-hidden
            style={{ left: n * bar * BEAT_PX }}
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-line/50"
          />
        ))}
        {track.clips.map((clip, index) => {
          const selected = props.selected?.trackId === track.id && props.selected.index === index;
          const notes = playedNotes(clip);
          const pitches = notes.map((n) => n.note);
          const low = Math.min(...pitches, 60);
          const span = Math.max(12, Math.max(...pitches, 60) - low + 1);
          return (
            <button
              key={index}
              type="button"
              aria-label={say(
                `Clip of ${track.name} at bar ${clip.start_beat / bar + 1}`,
                `Clip di ${track.name} alla battuta ${clip.start_beat / bar + 1}`,
              )}
              aria-pressed={selected}
              onClick={() => props.onSelect({ trackId: track.id, index })}
              style={{
                left: clip.start_beat * BEAT_PX,
                width: clip.length_beats * BEAT_PX,
              }}
              className={`absolute top-1.5 bottom-1.5 cursor-pointer overflow-hidden rounded-block border text-left ${
                selected
                  ? "border-accent bg-accent/20"
                  : "border-line-strong bg-panel-head hover:border-ink-muted"
              }`}
            >
              {notes.map((n, i) => (
                <span
                  key={i}
                  aria-hidden
                  style={{
                    left: n.beat * BEAT_PX,
                    width: Math.max(2, n.length_beats * BEAT_PX - 1),
                    bottom: `${((n.note - low) / span) * 100}%`,
                  }}
                  className="absolute h-[3px] bg-ink-muted"
                />
              ))}
            </button>
          );
        })}
        <Curves track={track} width={width} />
        {(track.scenes ?? []).map((event, i) => (
          <span
            key={i}
            title={say(
              `Scene ${track.patch.scenes?.[event.scene]?.name ?? event.scene}`,
              `Scena ${track.patch.scenes?.[event.scene]?.name ?? event.scene}`,
            )}
            style={{ left: event.beat * BEAT_PX }}
            className="pointer-events-none absolute top-0 -translate-x-1/2 font-mono text-[9px] text-accent"
          >
            ◆
          </span>
        ))}
      </div>
    </div>
  );
}

// The track's curves, each across the row's height from its lowest to its highest value.
function Curves({ track, width }: { track: SongTrack; width: number }) {
  const curves = [...track.automation.map((a) => a.points), ...(track.level ? [track.level] : [])];
  if (curves.length === 0) return null;
  return (
    <svg
      aria-hidden
      width={width}
      height={ROW_PX}
      className="pointer-events-none absolute inset-0 stroke-accent/70"
    >
      {curves.map((points, i) => {
        const values = points.map((p) => p.value);
        const low = Math.min(...values);
        const range = Math.max(...values) - low || 1;
        const y = (v: number) => ROW_PX - 6 - ((v - low) / range) * (ROW_PX - 12);
        const last = points[points.length - 1];
        const path = [
          `0,${y(points[0].value)}`,
          ...points.map((p) => `${p.beat * BEAT_PX},${y(p.value)}`),
          `${width},${y(last.value)}`,
        ].join(" ");
        return <polyline key={i} points={path} fill="none" strokeWidth={1} />;
      })}
    </svg>
  );
}
