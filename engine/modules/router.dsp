// The Crossroads: lets through only the notes of a range, so one keyboard plays several voices,
// each on its own notes: a drum kit on one track, a bass under a split. After a keyboard with
// several voices, each voice of the cable is let through or not on its own.
declare name "router";
declare piezo_label "Crocevia";
declare piezo_kind "smistatore di note";
declare piezo_jargon "note range / key split";
declare piezo_family "io";
declare piezo_behavior "passive";
declare piezo_inputs "pitch=Altezza:control,gate=Gate:gate,velocity=Velocità:control";
declare piezo_outputs "pitch=Altezza:control,gate=Gate:gate,velocity=Velocità:control";

import("stdfaust.lib");

// MIDI note numbers, as the keyboard's notes: 60 is middle C. Both act at once.
low = hslider("[0]low[label:Da nota]", 0, 0, 127, 1);
high = hslider("[1]high[label:A nota]", 127, 0, 127, 1);
pitch_mode = hslider("[2]tuning[label:Accordatura][style:menu{'come arriva':0;'dalla prima nota':1}]", 0, 0, 1, 1);

process(pitch, gate, velocity) = out_pitch, gate * inside, velocity * inside
with {
  // The note the pitch stands for: 1 unit per octave, 0 at middle C.
  note = rint(pitch * 12 + 60);
  inside = (note >= low) & (note <= high);
  // From the first note of the range, that note plays as middle C: each drum of a kit tuned
  // from its own note.
  out_pitch = select2(pitch_mode, pitch, pitch - (low - 60) / 12);
};
