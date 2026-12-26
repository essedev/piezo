import { say } from "@engine/locale";
import { apiCall } from "../../../lib/api-client";

export interface RenderState {
  id: string;
  song_version: number;
  current_version: number;
  status: "queued" | "rendering" | "done" | "failed";
  progress: number;
  error: string | null;
  loop: boolean;
  stems: boolean;
  wav: boolean;
  frames: number;
  expires_at: string | null;
  stems_expire_at: string | null;
}

export const rendersPath = (id: string) => `/api/songs/${encodeURIComponent(id)}/renders`;

export function startRender(id: string, version: number, loop: boolean, stems: boolean) {
  return apiCall<RenderState>(rendersPath(id), {
    method: "POST",
    body: JSON.stringify({ expected_version: version, loop, stems }),
  });
}

export function running(state?: RenderState | null) {
  return state?.status === "queued" || state?.status === "rendering";
}

/** A saved edit, even one made outside this page, invalidates the displayed mix. */
export function stale(state: RenderState, version: number) {
  return state.song_version !== version || state.current_version > version;
}

export function downloads(state: RenderState, version: number, now: number) {
  if (
    state.status !== "done" ||
    stale(state, version) ||
    (state.expires_at && Date.parse(state.expires_at) <= now)
  )
    return [];
  const formats = [];
  if (state.wav) formats.push({ path: "wav", label: "WAV 24 bit" });
  formats.push({ path: "flac", label: "FLAC" });
  if (state.stems && state.stems_expire_at && Date.parse(state.stems_expire_at) > now) {
    formats.push({ path: "stems.zip", label: say("Tracks ZIP", "Tracce ZIP") });
  }
  return formats;
}
