# UI skin

The current theme is a provisional minimal tech one: modules as flat graphite devices, almost black neutrals, an orange accent, Geist and Geist Mono, all in `frontend/src/index.css`. The exploration of a definitive skin is archived below, to be resumed once engine, canvas and loop with the LLM work. Since the UI is driven by data ([ARCHITECTURE](../ARCHITECTURE.md) #Key decisions) the skin is a theme to apply, not a rewrite.

## Colors of the current theme

Chosen with the concept `docs/concepts/concept-b-colori.html` (variant D for the colors, alternative 2 for the info button). The reasons are in [ARCHITECTURE](../ARCHITECTURE.md) #Key decisions.

- **One color, one meaning.** Saturated color belongs to the signals only, on thin marks: cables and the rings of the jacks. Audio `#ffd23f`, control `#4cc9f0`, gate `#ff5d8f` (`--color-signal-*`).
- **Graphite panels** (`--color-device`) for every module. The family is the color of the name, at low saturation (`--color-family-*`, OKLCH with lightness 0.78-0.82 and chroma 0.09-0.1); inputs and outputs stay in the panel's ink.
- **Cables.** The color of a cable is the signal of its outlet, also while it is dragged (from the outlet, or from the inlet it is being detached from). A cable is detached by taking its plug at the inlet, as on a modular: over an inlet jack with a cable the pointer is an open hand, which closes while the plug is held; the cable leaves the inlet and follows the pointer while staying attached to its outlet, with the same rope, which keeps swinging without jumps even when it goes back into a jack. Dropped on another inlet the cable moves there (a single undo step), on empty space or on a jack that does not accept it it is disconnected, put back in its inlet it stays as it was. On an inlet with several cables the last connected one is taken, so an extra cable to a busy inlet is brought starting from the outlet; an outlet, even with cables, is always the start of a new cable. A click on the plug selects the cable like a click on the ribbon. The shape is a narrow two-wire ribbon in one solid color, with a thin darker groove between the conductors and a mini plug of the same color that follows the cable's direction (variant C1b of `docs/concepts/concept-a-cavi.html`). The pulses that run while the audio plays are a lighter tint of the same color, and today they pulse the same way on every cable: the level per jack is in the [BACKLOG](../BACKLOG.md).
- **Logo.** The wordmark "piezo" with the stem of the p as a cable ending in its plug (variant F1 of `docs/concepts/concept-a-logo.html`), in the `Wordmark` component of `frontend/src/features/workspace/components/chrome.tsx` with the theme's colors; the favicon (`frontend/public/favicon.svg`) is the p alone.
- **Jacks.** The ring takes the signal the jack carries or expects, dimmed towards the edge of the panel; under the pointer, or when a cable reaches it, it lights up fully. The jack's title says label and signal.
- **Legend.** The three signals (audio, control, gate) in a strip above the minimap, as wide as it and with the same frame, so the two read as one block. In the immersive view it stays hidden with the minimap and appears with it when the pointer reaches the bottom right corner.
- **Orange accent** only for LEDs, knob arcs and selection. No cable and no family uses it.
- **Workspace bar.** A single row: on the left logo, menus and patch name (which shrinks first), on the right the notes being played, the Start/Stop button and the audio status (a thin level and a dot: green when running with at least one MIDI keyboard connected; amber with MIDI unavailable or still waiting for permission, lost events or no MIDI keyboard connected, even if the computer keyboard plays; red on error; `--color-ok` and `--color-warn` only there), which opens the Audio panel with latency, sample rate, MIDI and levels. The dot follows keyboards being plugged and unplugged while the audio plays. In the main menu the bar shows only the audio status: the audio starts from the Listen button of the open patch, which becomes Stop while it plays. No footer: the commands are under Help and "?", and with a Keyboard and the audio on a single line appears on how to play, which can be closed and stays closed in that browser.
- **Studio page.** The type of the module ("oscillator") is the button that opens its Studio page: always underlined with dots, under the pointer or with focus it brightens and the underline becomes solid and orange. It is a real button, reachable with Tab, with an accessible name that says which page it opens, and it does not drag the module. The module's right button menu has the same entry.

## The starting module: the crystal

The block that generates the signal everything starts from is a crystal, and the metaphor is grounded: in electronics the time reference is a quartz crystal that vibrates when it receives current (the piezoelectric effect, hence the name of the project). The crystal is not decoration: it shows the real sound and, later, the estimated emotion (ideas in the [BACKLOG](../BACKLOG.md)).

## The three directions explored

The same module in every image: a crystal at the center, four knobs (PITCH, SHAPE, DRIFT, LEVEL), a switch, IN and OUT jacks. The prompts are in `ui-skin/prompts/`.

### A. Alchemical-electric laboratory

Steampunk as material (brass, copper, wood, glass), cyberpunk only as light.

![Single image, direction A](ui-skin/a1-single.jpg)

![Triptych, direction A](ui-skin/a-alchemical.jpg)

- The most coherent: every variant can be built as a UI.
- The third variant (ivory, brass, crystal under a glass dome) is the most readable.
- The second (copper with patina) has labels that are hard to read.

### B. Cyberpunk first

![Triptych, direction B](ui-skin/b-cyberpunk.jpg)

- A colder style, but with the best functional ideas.
- Center variant: numeric displays above the knobs, which solve precision.
- Right variant: a waveform projected around the crystal, that is the crystal showing the sound.

### C. High resolution pixel art

![Triptych, direction C](ui-skin/c-pixel-art.jpg)

- A very strong identity, but the third variant has errors (wrong and duplicated labels): generated pixel art does not stay consistent, it would take an artist's hand.
- The first variant (warm) brings a useful idea: knobs on one side, jacks on the other.

## Proposed combination

Base A3 (ivory, brass, crystal under a dome), with the numeric displays of B2 rendered as nixie digits and the waveform of B3 drawn on the dome. Steampunk as material, cyberpunk as luminous information.

## How to resume

1. A single image of the combination, to fix the reference.
2. An HTML mock with the crystal as a WebGL shader that reacts to a real oscillator.
3. The theme applied to the existing rack; a check with a dozen modules side by side.

## Notes on the method

- Images generated with Nano Banana Pro through OpenRouter: about $0.14 for a 2K image, about $0.25 for a 4K triptych.
- Triptychs (three variants of the same style in one image) save money and help comparison; never different styles in the same image, the model makes them uniform.
- The images serve to choose the style, they are not the design: details are checked in the mock in code.
