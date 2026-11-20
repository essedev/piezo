"""The size of a module on the canvas and where its jacks are, in canvas units (CSS px at zoom 1).

The one place the backend knows how the page draws a device (module-node.tsx, knob.tsx,
switch-control.tsx and the theme in index.css): add_module and arrange place modules with it,
check_patch and get_patch report boxes from it. The numbers below are the page's own: Tailwind
spacing, fixed control heights and the line heights of its fonts. frontend/e2e/footprint.spec.ts
renders every module type and compares the page with these footprints, within 1 px: a change of
the device's drawing that breaks it must update this file in the same commit.

Text that wraps is estimated with the advance of the monospace font (Geist Mono, 0.6 em): the
subtitle "kind · id" goes on a second line when it does not fit, and a jack label wraps at its
cell's width.
"""

import math
import re
from dataclasses import dataclass

from app.engine.catalog import ModuleSpec

UNIT = 60  # one knob or one jack wide, like a hardware module's HP
PADDING = 16  # the faceplate's side padding, both sides together
BORDER = 1
MONO_ADVANCE = 0.6  # em: every glyph of Geist Mono is this wide

# Header: pt-2.5, the name (10.5 px, line height 1.5), the subtitle (9 px, line height 1.5), pb-2.
HEADER_TOP = 10.0
NAME_LINE = 10.5 * 1.5
SUBTITLE_SIZE = 9.0
SUBTITLE_LINE = SUBTITLE_SIZE * 1.5
SUBTITLE_GAP = 4.0  # gap-x-1 between the kind and "· id"
HEADER_BOTTOM = 8.0
HEADER_SIDES = 24.0  # px-3

# Controls: a knob or a switch is a label box (18), its body (34) and its value (9.5 px, line
# height 1.5), with gap-1 between them; rows are gap-y-2 apart, the grid ends with pb-3.
CONTROL_HEIGHT = 18 + 4 + 34 + 4 + 9.5 * 1.5
CONTROL_ROW_GAP = 8.0
CONTROLS_BOTTOM = 12.0

# A display module (scope, spectrum) is at least DISPLAY_UNITS wide and shows its picture
# between the header and the controls: h-24, then mb-2.
DISPLAY_UNITS = 5
DISPLAY_HEIGHT = 96.0 + 8.0

# Jack strip: border-t, py-1.5 on the strip and again on its cells, the label rows (8 px,
# leading 9 px), gap-y-1, then the 18 px jack.
STRIP_FRAME = 1 + 6 + 6 + 6 + 6
JACK_LABEL_LINE = 9.0
JACK_LABEL_SIZE = 8.0
JACK_LABEL_TRACKING = 0.06  # em
JACK_LABEL_WIDTH = UNIT - 8  # px-1 inside the 60 px cell
JACK_GAP = 4.0
JACK = 18.0
STRIP_SIDE = 8.0  # px-2


@dataclass(frozen=True)
class Port:
    """The center of a jack, from the module's top left corner."""

    x: float
    y: float


@dataclass(frozen=True)
class Footprint:
    """A module's box on the canvas and the centers of its jacks, from its top left corner."""

    width: float
    height: float
    inputs: dict[str, Port]
    outputs: dict[str, Port]

    def to_json(self) -> dict[str, object]:
        """The footprint as tools and the API show it, rounded to a hundredth of a px."""
        return {
            "width": self.width,
            "height": round(self.height, 2),
            "inputs": {k: {"x": p.x, "y": round(p.y, 2)} for k, p in self.inputs.items()},
            "outputs": {k: {"x": p.x, "y": round(p.y, 2)} for k, p in self.outputs.items()},
        }


def control_columns(spec: ModuleSpec) -> int:
    """Controls per row: what the module asks for, otherwise up to four in one row."""
    if spec.columns > 0:
        return spec.columns
    return len(spec.params) if len(spec.params) <= 4 else 3


def module_units(spec: ModuleSpec) -> int:
    """Width in units: room for a row of controls and for every jack in one row."""
    least = DISPLAY_UNITS if spec.display else 3
    return max(least, control_columns(spec), len(spec.inputs) + len(spec.outputs))


def _text_width(text: str, size: float, tracking: float = 0.0) -> float:
    return len(text) * size * (MONO_ADVANCE + tracking)


def _wrapped_lines(text: str, width: float, size: float, tracking: float = 0.0) -> int:
    """Lines of text wrapped as the browser does in a box this wide: at spaces and after a
    hyphen ("PASSA-" then "BASSO"); a piece too long overflows its line."""
    lines, current = 1, ""
    for word in text.split():
        pieces = re.findall(r"[^-]+-?|-", word)
        for index, piece in enumerate(pieces):
            joint = "" if index > 0 or not current else " "
            candidate = f"{current}{joint}{piece}"
            if current and _text_width(candidate, size, tracking) > width:
                lines += 1
                current = piece
            else:
                current = candidate
    return lines


def _subtitle_lines(spec: ModuleSpec, module_id: str, width: float) -> int:
    room = width - 2 * BORDER - HEADER_SIDES
    kind = _text_width(spec.kind, SUBTITLE_SIZE)
    if kind > room:
        # The kind wraps and takes the whole line: "· id" starts a line of its own.
        return _wrapped_lines(spec.kind, room, SUBTITLE_SIZE) + 1
    tail = _text_width(f"· {module_id}", SUBTITLE_SIZE)
    return 1 if kind + SUBTITLE_GAP + tail <= room else 2


def _label_lines(spec: ModuleSpec) -> int:
    ports = [*spec.inputs, *spec.outputs]
    return max(
        _wrapped_lines(p.label.upper(), JACK_LABEL_WIDTH, JACK_LABEL_SIZE, JACK_LABEL_TRACKING)
        for p in ports
    )


def footprint(spec: ModuleSpec, module_id: str | None = None) -> Footprint:
    """The footprint of a module of this type; the id only matters to the subtitle's wrap.

    Without an id, the first instance's (`<label>-1`): a much longer id may add a line.
    """
    module_id = module_id or f"{spec.label.lower()}-1"
    units = module_units(spec)
    width = float(units * UNIT + PADDING)
    header = (
        HEADER_TOP
        + NAME_LINE
        + SUBTITLE_LINE * _subtitle_lines(spec, module_id, width)
        + HEADER_BOTTOM
    )
    controls = 0.0
    if spec.params:
        columns = max(1, min(units, control_columns(spec)))
        rows = math.ceil(len(spec.params) / columns)
        controls = rows * CONTROL_HEIGHT + (rows - 1) * CONTROL_ROW_GAP + CONTROLS_BOTTOM
    strip = 0.0
    if spec.inputs or spec.outputs:
        strip = STRIP_FRAME + JACK_LABEL_LINE * _label_lines(spec) + JACK_GAP + JACK
    display = DISPLAY_HEIGHT if spec.display else 0.0
    height = 2 * BORDER + header + display + controls + strip
    # Jack centers: half a jack above the strip's bottom padding (two py-1.5) and the border.
    jack_y = height - BORDER - 6 - 6 - JACK / 2
    first = BORDER + STRIP_SIDE
    inputs = {p.id: Port(first + UNIT * i + UNIT / 2, jack_y) for i, p in enumerate(spec.inputs)}
    # The output plate sits right; when the jacks fill the strip it follows the inputs instead.
    plate = max(
        first + UNIT * len(spec.inputs), width - BORDER - STRIP_SIDE - UNIT * len(spec.outputs)
    )
    outputs = {p.id: Port(plate + UNIT * j + UNIT / 2, jack_y) for j, p in enumerate(spec.outputs)}
    return Footprint(width=width, height=height, inputs=inputs, outputs=outputs)
