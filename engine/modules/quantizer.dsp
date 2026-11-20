// The Staff: snaps a control signal to the notes of a scale, as a melody written on a staff
// can only sit on its lines and spaces. A short gate marks every change of note.
declare name "quantizer";
declare piezo_label "Pentagramma";
declare piezo_kind "quantizzatore";
declare piezo_jargon "quantizer";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:control";
declare piezo_outputs "out=Uscita:control,change=Cambio:gate";

import("stdfaust.lib");

scale = hslider("[0]scale[label:Scala][style:menu{'cromatica':0;'maggiore':1;'minore':2;'dorica':3;'frigia':4;'lidia':5;'misolidia':6;'penta magg':7;'penta min':8;'esatonale':9}]", 1, 0, 9, 1);
root = hslider("[1]root[label:Tonica][style:menu{'Do':0;'Do#':1;'Re':2;'Mib':3;'Mi':4;'Fa':5;'Fa#':6;'Sol':7;'Lab':8;'La':9;'Sib':10;'Si':11}]", 0, 0, 11, 1);

// For each scale, twelve rows: the offset from a semitone above the root to the nearest note
// of the scale, ties going down. Generated with the scales above, in their order.
snaps = waveform{0,0,0,0,0,0,0,0,0,0,0,0,0,-1,0,-1,0,0,-1,0,-1,0,-1,0,0,-1,0,0,-1,0,-1,0,0,-1,0,-1,0,-1,0,0,-1,0,-1,0,-1,0,0,-1,0,0,-1,0,-1,0,-1,0,0,-1,0,-1,0,-1,0,-1,0,-1,0,0,-1,0,-1,0,0,-1,0,-1,0,0,-1,0,-1,0,0,-1,0,-1,0,-1,0,-1,1,0,-1,0,-1,1,0,-1,1,0,-1,0,-1,0,-1,1,0,-1,0,-1,0,-1,0,-1,0,-1,0,-1,0,-1};

process(x) = out, (timer > 0)
with {
  // The nearest semitone, counted from the root.
  n = floor(x * 12 - root + 0.5);
  degree = n - 12 * floor(n / 12);
  offset = snaps, int(scale * 12 + degree) : rdtable;
  out = (n + offset + root) / 12;
  // Five milliseconds of gate from every change of note.
  changed = out != out';
  timer = ((-(1) : max(0)), int(0.005 * ma.SR) : select2(changed)) ~ _;
};
