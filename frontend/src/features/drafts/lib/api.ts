// The typed client of songs and rounds of drafts (docs/features/drafts.md): the rounds MCP
// clients opened under /api/rounds, their drafts, and the user's choice with a judgment.
import { apiCall } from "../../../lib/api-client";
import type { Annotation, Features, Judgment, Playable } from "../../moments/lib/api";

/** A point of a song render's curve: one bar of the mix. */
export interface BarPoint {
  beat: number;
  bar: number;
  start_s: number;
  rms_dbfs: number;
  peak_dbfs: number;
  centroid_hz: number | null;
  onsets: number;
}

/** A done render of a song, with its mix to play. */
export interface SongRender {
  id: string;
  song_version: number;
  // Kept because the user judged or chose it: it never expires.
  kept: boolean;
  expires_at: string | null;
  duration_s: number;
  features: Features;
  curve: BarPoint[] | null;
  audio_url: string;
  created_at: string;
}

/** A judgment of a song render. */
export interface SongJudgment extends Annotation {
  song_render_id: string | null;
  song_version: number;
}

/** A song as the page lists it. */
export interface SongSummary {
  id: string;
  title: string;
  version: number;
  tempo_bpm: number;
  meter: string;
  duration_s: number;
  track_count: number;
  updated_at: string;
  render: SongRender | null;
  judgment: SongJudgment | null;
  judgment_count: number;
}

/** Where a draft stands in its round. */
export type DraftStatus = "proposed" | "discarded" | "chosen";

/** A draft: a song with what it commits to. */
export interface Draft extends SongSummary {
  commitments: string[];
  status: DraftStatus;
  discard_reason: string | null;
  // 1 minus the likeness to the closest song already made, and that song's title.
  novelty: number | null;
  nearest_title: string | null;
  // With the cues of a video: the worst accent's distance from a sound, and whether all land.
  worst_accent_ms: number | null;
  accents_within: boolean | null;
}

/** A round in the list. */
export interface RoundSummary {
  id: string;
  title: string;
  intent: string;
  avoid: string[];
  has_cues: boolean;
  chosen_song_id: string | null;
  draft_count: number;
  discarded_count: number;
  created_at: string;
}

/** A round with its drafts. */
export interface RoundDetail extends RoundSummary {
  cues: unknown;
  drafts: Draft[];
  // Below it a draft is discarded when its render is measured.
  novelty_threshold: number;
}

/** The render of a song as the shared player plays it. */
export function playable(render: SongRender): Playable {
  return {
    id: render.id,
    audio_url: render.audio_url,
    sample_rate: 48000,
    frames: Math.round(render.duration_s * 48000),
  };
}

const path = (id: string) => `/api/rounds/${encodeURIComponent(id)}`;

/** The user's rounds, newest first. */
export function fetchRounds(): Promise<RoundSummary[]> {
  return apiCall("/api/rounds");
}

/** One round with its drafts. */
export function fetchRound(id: string): Promise<RoundDetail> {
  return apiCall(path(id));
}

/** The user's choice of a draft, with their judgment of the render they heard. */
export function chooseDraft(
  roundId: string,
  songId: string,
  renderId: string,
  judgment: Judgment,
): Promise<SongJudgment> {
  return apiCall(`${path(roundId)}/choose`, {
    method: "POST",
    body: JSON.stringify({ song_id: songId, render_id: renderId, ...judgment }),
  });
}

/** Deletes a round with its drafts (soft); the chosen draft stays a song of the library. */
export function deleteRound(id: string): Promise<void> {
  return apiCall(path(id), { method: "DELETE", body: "{}" });
}
