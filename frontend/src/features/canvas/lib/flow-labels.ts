// What React Flow says to a screen reader on the canvas, in the page's language and in the words
// of piezo: a node is a module or a frame, an edge a cable.
import type { Locale } from "@engine/locale";

/** The labels of the canvas's own controls and instructions, for ReactFlow's ariaLabelConfig. */
export function flowLabels(locale: Locale) {
  const say = (en: string, it: string) => (locale === "it" ? it : en);
  return {
    "node.a11yDescription.default": say(
      "Press Enter or Space to select it, Delete to remove it, Escape to cancel.",
      "Premi Invio o Spazio per selezionarlo, Canc per toglierlo, Esc per annullare.",
    ),
    "node.a11yDescription.keyboardDisabled": say(
      "Press Enter or Space to select it, then the arrow keys to move it. Delete removes it, Escape cancels.",
      "Premi Invio o Spazio per selezionarlo, poi le frecce per spostarlo. Canc lo toglie, Esc annulla.",
    ),
    "node.a11yDescription.ariaLiveMessage": ({ x, y }: { x: number; y: number }) =>
      say(`Moved to x ${x}, y ${y}`, `Spostato a x ${x}, y ${y}`),
    "edge.a11yDescription.default": say(
      "Press Enter or Space to select the cable, Delete to remove it, Escape to cancel.",
      "Premi Invio o Spazio per selezionare il cavo, Canc per toglierlo, Esc per annullare.",
    ),
    "controls.ariaLabel": say("View of the canvas", "Vista del canvas"),
    "controls.zoomIn.ariaLabel": say("Zoom in", "Ingrandisci"),
    "controls.zoomOut.ariaLabel": say("Zoom out", "Riduci"),
    "controls.fitView.ariaLabel": say("Show the whole patch", "Inquadra tutta la patch"),
    "minimap.ariaLabel": say("Map of the patch", "Mappa della patch"),
    "handle.ariaLabel": say("Jack", "Presa"),
  };
}
