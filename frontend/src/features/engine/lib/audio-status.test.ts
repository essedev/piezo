import { describe, expect, it } from "vitest";
import type { MidiState } from "../../input/hooks/use-midi-input";
import { audioStatus, midiText } from "./audio-status";

const noKeyboard: MidiState = { status: "ready", devices: [] };

describe("audioStatus", () => {
  it("is quiet while the audio is off or starting", () => {
    expect(audioStatus("idle", noKeyboard).tone).toBe("idle");
    expect(audioStatus("loading", noKeyboard).tone).toBe("idle");
  });

  it("is fine when running without a MIDI keyboard", () => {
    expect(audioStatus({ lost: 0 }, noKeyboard)).toEqual({ tone: "ok", label: "in funzione" });
    expect(audioStatus({ lost: 0 }, { status: "pending" }).tone).toBe("ok");
  });

  it("warns when MIDI cannot work or events were lost", () => {
    expect(audioStatus({ lost: 0 }, { status: "denied", message: "no" }).tone).toBe("warn");
    expect(audioStatus({ lost: 0 }, { status: "unsupported" }).tone).toBe("warn");
    expect(audioStatus({ lost: 3 }, noKeyboard).label).toBe("in funzione, eventi persi");
  });

  it("fails on an engine error, whatever MIDI says", () => {
    expect(audioStatus("error", { status: "denied", message: "no" }).tone).toBe("danger");
  });
});

describe("midiText", () => {
  it("lists the connected devices", () => {
    expect(midiText(noKeyboard)).toBe("nessuna tastiera collegata");
    expect(midiText({ status: "ready", devices: ["KeyStep", "Launchkey"] })).toBe(
      "KeyStep, Launchkey",
    );
  });
});
