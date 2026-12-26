// The typed client of the moments (docs/features/moments.md #Page API): the library
// under /api/moments, a render's FLAC, and the user's judgments.
import { say } from "@engine/locale";
import { apiCall } from "../../../lib/api-client";
import { languageHeaders } from "../../../lib/locale";
import type { MomentNote } from "./recorder";

/** The features of a render (backend/app/render/features.py), the values this page reads. */
export interface Features {
  version: number;
  level: {
    rms_dbfs: number;
    peak_dbfs: number;
    loudest_dbfs: number;
    clipped_ratio: number;
    sounding_ratio: number;
    silent: boolean;
  };
  brightness: { centroid_hz: number | null; rolloff_hz: number | null };
  roughness: { value: number | null; flatness: number | null };
  attack: { attack_ms: number | null; onsets: number; onset_times_s?: number[] };
  register: {
    pitch_hz: number | null;
    pitch_midi: number | null;
    pitch_name: string | null;
    low_midi: number | null;
    high_midi: number | null;
    voiced_ratio: number;
  };
  mode: {
    tonic: string | null;
    mode: "major" | "minor" | null;
    correlation: number | null;
    clarity: number | null;
  };
  tempo: { bpm: number | null; source: "moment" | "notes" | "audio" | null; onset_rate_hz: number };
}

/** A render of a moment: the engine that made it, its features, where its audio is. */
export interface Render {
  id: string;
  engine_version: string;
  // Made by the engine.wasm the page runs now.
  current_engine: boolean;
  sample_rate: number;
  frames: number;
  samples_sha256: string;
  features: Features;
  audio_url: string;
  audio_bytes: number | null;
  created_at: string;
}

/** A judgment of a moment: valence and arousal from -1 to 1, words, a note. */
export interface Annotation {
  id: string;
  render_id: string | null;
  valence: number | null;
  arousal: number | null;
  words: string[];
  note: string | null;
  created_at: string;
}

/** A moment in the library list. */
export interface MomentSummary {
  id: string;
  title: string | null;
  patch_id: string | null;
  duration_s: number;
  tempo_bpm: number | null;
  note_count: number;
  module_types: string[];
  created_at: string;
  updated_at: string;
  render: Render | null;
  annotation: Annotation | null;
  annotation_count: number;
}

/** A moment with its notes, every render (newest first) and every judgment. */
export interface MomentDetail extends MomentSummary {
  patch: unknown;
  notes: MomentNote[];
  renders: Render[];
  annotations: Annotation[];
}

/** A page of the library; next_before continues it. */
export interface MomentPage {
  moments: MomentSummary[];
  next_before: string | null;
}

/** A moment to save from the live patch: live_version refuses it if the patch moved on. */
export interface NewMoment {
  title: string | null;
  notes: MomentNote[];
  duration_s: number;
  live_version?: number;
}

/** What the user says of a sound: valence and arousal from -1 to 1, words, a note. */
export interface Judgment {
  valence: number | null;
  arousal: number | null;
  words: string[];
  note: string | null;
}

/** A judgment of the render the user listened to. */
export interface NewAnnotation extends Judgment {
  render_id: string;
}

/** Anything the shared player plays: a render's audio, its length and an id. */
export type Playable = Pick<Render, "id" | "audio_url" | "frames" | "sample_rate">;

export const PAGE_SIZE = 20;

const path = (id: string) => `/api/moments/${encodeURIComponent(id)}`;
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

/** A page of the user's moments, newest first, after `before` if given. */
export function fetchMoments(before: string | null): Promise<MomentPage> {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (before) query.set("before", before);
  return apiCall(`/api/moments?${query}`);
}

/** Whether the server has the model that search by description needs (CLAP, optional). */
export function fetchSearchStatus(): Promise<{ by_description: boolean }> {
  return apiCall("/api/moments/search/status");
}

/** One moment in full. */
export function fetchMoment(id: string): Promise<MomentDetail> {
  return apiCall(path(id));
}

/** Saves a moment from the live patch; the server renders it before answering. */
export function createMoment(moment: NewMoment): Promise<MomentDetail> {
  return apiCall("/api/moments", post(moment));
}

/** A new title for a moment, or none. */
export function retitleMoment(id: string, title: string | null): Promise<MomentDetail> {
  return apiCall(path(id), { method: "PATCH", body: JSON.stringify({ title }) });
}

/** Deletes a moment (soft delete). */
export function deleteMoment(id: string): Promise<void> {
  return apiCall(path(id), { method: "DELETE", body: "{}" });
}

/** The render of the current engine: made now if the moment has none yet. */
export function renderMoment(id: string): Promise<Render> {
  return apiCall(`${path(id)}/render`, post({}));
}

/** Records a judgment of a moment. */
export function annotateMoment(id: string, annotation: NewAnnotation): Promise<Annotation> {
  return apiCall(`${path(id)}/annotations`, post(annotation));
}

/** Deletes a judgment (soft delete). */
export function deleteAnnotation(momentId: string, annotationId: string): Promise<void> {
  return apiCall(`${path(momentId)}/annotations/${encodeURIComponent(annotationId)}`, {
    method: "DELETE",
    body: "{}",
  });
}

/** The FLAC bytes of a render. */
export async function fetchAudio(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: "same-origin", headers: languageHeaders() });
  if (!response.ok)
    throw new Error(
      say(
        `audio not available (error ${response.status})`,
        `audio non disponibile (errore ${response.status})`,
      ),
    );
  return response.arrayBuffer();
}
