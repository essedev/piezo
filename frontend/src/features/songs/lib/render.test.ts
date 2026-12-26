import { describe, expect, it } from "vitest";
import { downloads, running, stale, type RenderState } from "./render";

const now = Date.parse("2026-12-26T14:00:00Z");
const day = 86400000;
const ready: RenderState = {
  id: "render",
  status: "done",
  error: null,
  progress: 1,
  song_version: 2,
  current_version: 2,
  wav: true,
  stems: true,
  loop: false,
  frames: 1046400,
  expires_at: null,
  stems_expire_at: new Date(now + day).toISOString(),
};

describe("song render delivery", () => {
  it.each(["queued", "rendering", "failed"] as const)("handles %s without a link", (status) => {
    const job = { ...ready, status };
    expect(running(job)).toBe(status !== "failed");
    expect(downloads(job, 2, now)).toEqual([]);
  });

  it("hides stale exports after either a local save or an external edit", () => {
    expect(stale(ready, 3)).toBe(true);
    expect(downloads(ready, 3, now)).toEqual([]);
    expect(downloads({ ...ready, current_version: 3 }, 2, now)).toEqual([]);
  });

  it("keeps both mix formats after the stems expire, and only FLAC on legacy renders", () => {
    expect(downloads(ready, 2, now).map((f) => f.path)).toEqual(["wav", "flac", "stems.zip"]);
    expect(downloads(ready, 2, now + day).map((f) => f.path)).toEqual(["wav", "flac"]);
    expect(downloads({ ...ready, wav: false, stems: false }, 2, now).map((f) => f.path)).toEqual([
      "flac",
    ]);
    expect(downloads({ ...ready, expires_at: ready.stems_expire_at }, 2, now + day)).toEqual([]);
  });
});
