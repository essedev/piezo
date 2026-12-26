// The typed client of the song document (docs/features/songs.md #The page (P5)): the page starts a
// song, reads it whole and saves it whole, with the version it read.
import type { Text } from "@engine/locale";
import type { Song } from "@engine/song";
import { apiCall } from "../../../lib/api-client";
import type { SongSummary } from "../../drafts/lib/api";

/** A song whole, as the page edits it. */
export interface SongDocument {
  id: string;
  title: string;
  version: number;
  document: Song;
}

/** A song piezo comes with. */
export interface ExampleSong {
  id: string;
  title: string;
  description: Text;
  use: string;
  tempo_bpm: number;
  duration_s: number;
  track_count: number;
}

const path = (id: string) => `/api/songs/${encodeURIComponent(id)}`;

/** The user's songs, last changed first. */
export function fetchSongs(): Promise<SongSummary[]> {
  return apiCall("/api/songs");
}

/** Starts an empty song. */
export function createSong(title: string): Promise<SongDocument> {
  return apiCall("/api/songs", { method: "POST", body: JSON.stringify({ title }) });
}

/** The songs piezo comes with, in order. */
export function fetchExampleSongs(): Promise<ExampleSong[]> {
  return apiCall("/api/songs/examples");
}

/** Copies an example among the user's songs. */
export function copyExampleSong(id: string): Promise<SongDocument> {
  return apiCall(`/api/songs/examples/${encodeURIComponent(id)}`, { method: "POST", body: "{}" });
}

/** A song whole. */
export function fetchSongDocument(id: string): Promise<SongDocument> {
  return apiCall(`${path(id)}/document`);
}

/** Saves a song whole over the version the page read; a 409 when it changed meanwhile. */
export function saveSongDocument(
  id: string,
  document: Song,
  expectedVersion: number,
  title?: string,
): Promise<SongDocument> {
  return apiCall(`${path(id)}/document`, {
    method: "PUT",
    body: JSON.stringify({ document, expected_version: expectedVersion, title }),
  });
}
