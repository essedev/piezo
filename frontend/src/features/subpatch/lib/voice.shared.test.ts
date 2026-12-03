// The shared voice cases in contracts/voices, also run by pytest on backend/app/patch/voice.py.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Patch, Position } from "@engine/patch";
import { catalog } from "../../../test/catalog";
import type { Operation } from "../../patch/lib/operations";
import { insertVoiceOps, NotAVoice, refreshVoiceOps } from "./voice";

interface VoiceCase {
  name: string;
  kind: "insert" | "refresh";
  patch: Patch;
  voice: { id: string; name: string; patch: Patch } | Patch;
  position?: Position;
  definition?: string;
  expect?: Operation[];
  error?: true;
}

const cases = (
  JSON.parse(
    readFileSync(new URL("../../../../../contracts/voices/voices.json", import.meta.url), "utf8"),
  ) as { cases: VoiceCase[] }
).cases;

describe("voices", () => {
  for (const c of cases) {
    it(c.name, () => {
      const run = () =>
        c.kind === "insert"
          ? insertVoiceOps(
              c.patch,
              catalog,
              c.voice as { id: string; name: string; patch: Patch },
              c.position!,
            )
          : refreshVoiceOps(c.patch, c.definition!, c.voice as Patch);
      if (c.error) expect(run).toThrow(NotAVoice);
      else expect(run()).toEqual(c.expect);
    });
  }
});
