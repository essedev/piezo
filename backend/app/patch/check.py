"""Static checks of a patch: what will keep it silent or surprise the user, without rendering.

Used by the MCP tool check_patch, so a model can sanity check its work before asking the user
to listen. Pure: the patch, the catalog and whether a page of the user is open. Every finding
has a severity (error: nothing will be heard; warning: probably not what was meant; info: worth
knowing, often fine), a code, the modules involved, what is wrong and a suggested fix.

Some checks know what a module does, beyond what the catalog declares: the VCA multiplies its
input by its control (engine/modules/vca.dsp), so an empty control input closes it.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Literal

from app.engine.catalog import Catalog, ModuleSpec
from app.engine.labels import in_english
from app.patch.schema import Patch, cable_key, patch_catalog

type Severity = Literal["error", "warning", "info"]

# Parameters that silence what passes through a module when they are at zero.
LEVEL_PARAMS = ("gain", "volume", "level")
# Inputs that multiply the signal: nothing connected means nothing comes out.
CLOSING_INPUTS = {("vca", "cv")}
SEQUENCER_STEPS = 8


@dataclass(frozen=True)
class Finding:
    """One problem found in the patch, with a suggested fix."""

    severity: Severity
    code: str
    message: str
    fix: str
    modules: list[str] = field(default_factory=list)

    def to_json(self) -> dict[str, object]:
        """The finding as check_patch returns it."""
        return {
            "severity": self.severity,
            "code": self.code,
            "modules": self.modules,
            "message": self.message,
            "fix": self.fix,
        }


def _name(spec: ModuleSpec | None, module_id: str) -> str:
    if spec is None:
        return module_id
    english = in_english(spec)
    return f"{module_id} ({english.label}, {english.kind})"


def check_patch(patch: Patch, catalog: Catalog, *, pages_open: int) -> list[Finding]:
    """Every finding about the patch, errors first, in a stable order. A sub-patch instance is
    judged as a module, by its definition's spec."""
    catalog = patch_catalog(catalog, patch)
    specs = {m.id: catalog.module(m.type) for m in patch.modules}
    params = {m.id: m.params for m in patch.modules}
    feeds: dict[str, set[str]] = defaultdict(set)  # module -> modules it receives from
    wired: set[str] = set()
    inputs_used: set[tuple[str, str]] = set()
    for cable in patch.cables:
        feeds[cable.to.module].add(cable.from_.module)
        wired |= {cable.from_.module, cable.to.module}
        inputs_used.add((cable.to.module, cable.to.port))

    outputs = [i for i, s in specs.items() if s is not None and s.type == "output"]
    upstream: set[str] = set()
    todo = list(outputs)
    while todo:
        for source in feeds[todo.pop()]:
            if source not in upstream:
                upstream.add(source)
                todo.append(source)

    findings: list[Finding] = []
    findings += _output_findings(outputs, upstream, specs, feeds)
    findings += _path_findings(upstream | set(outputs), specs, params, inputs_used)
    for module_id, spec in specs.items():
        if module_id not in wired and len(specs) > 1:
            findings.append(
                Finding(
                    "warning",
                    "unconnected_module",
                    f"{_name(spec, module_id)} has no cables: it does nothing.",
                    "Connect it, or remove it if it is not needed.",
                    [module_id],
                )
            )
        # A display module (scope, spectrum) is there to look at a signal, not to be heard.
        elif (
            module_id in wired
            and outputs
            and module_id not in upstream | set(outputs)
            and not (spec is not None and spec.display)
        ):
            findings.append(
                Finding(
                    "info",
                    "off_the_path",
                    f"{_name(spec, module_id)} does not reach the output: it is not heard, "
                    "directly or through what it modulates.",
                    "Connect its chain towards the output, or remove it.",
                    [module_id],
                )
            )
        if spec is not None and spec.type == "sequencer":
            findings += _sequencer_findings(module_id, spec, params[module_id])
    findings += _signal_findings(patch, specs)
    if pages_open == 0 and any(s is not None and s.type == "keyboard" for s in specs.values()):
        findings.append(
            Finding(
                "info",
                "keyboard_without_page",
                "The patch has a keyboard, but no piezo page of the user is open: nobody can "
                "play it, and play_test_note reaches nothing.",
                "Ask the user to open piezo and switch the audio on.",
                [i for i, s in specs.items() if s is not None and s.type == "keyboard"],
            )
        )
    order = {"error": 0, "warning": 1, "info": 2}
    return sorted(findings, key=lambda f: (order[f.severity], f.code, f.modules))


def _output_findings(
    outputs: list[str],
    upstream: set[str],
    specs: dict[str, ModuleSpec | None],
    feeds: dict[str, set[str]],
) -> list[Finding]:
    if not specs:
        return [
            Finding(
                "error",
                "empty_patch",
                "The patch is empty.",
                "Add a sound source (Crystal, the oscillator) and an output (Speaker).",
            )
        ]
    if not outputs:
        return [
            Finding(
                "error",
                "no_output",
                "There is no output module (Speaker): nothing can be heard.",
                "Add an output module and connect the end of the chain to its inputs.",
            )
        ]
    findings: list[Finding] = []
    for output in outputs:
        if not feeds[output]:
            findings.append(
                Finding(
                    "error",
                    "output_unconnected",
                    f"{_name(specs[output], output)} has nothing connected to its inputs.",
                    "Connect the last module of the chain (often Valve, the amplifier) to "
                    "its left and right inputs.",
                    [output],
                )
            )
    if any(feeds[o] for o in outputs) and not any(
        (s := specs[i]) is not None and s.family == "sound" for i in upstream
    ):
        findings.append(
            Finding(
                "error",
                "no_sound_source",
                "No chain from a sound source (a module of the sound family, like Crystal) "
                "reaches the output: what arrives there is not sound.",
                "Put an oscillator at the start of the chain that ends in the output.",
                sorted(outputs),
            )
        )
    return findings


def _path_findings(
    path: set[str],
    specs: dict[str, ModuleSpec | None],
    params: dict[str, dict[str, float]],
    inputs_used: set[tuple[str, str]],
) -> list[Finding]:
    findings: list[Finding] = []
    for module_id in sorted(path):
        spec = specs[module_id]
        if spec is None:
            continue
        for param in LEVEL_PARAMS:
            # A cable into the level opens it from zero: then zero is the resting point.
            modulated = (module_id, param) in inputs_used
            if (
                spec.param(param) is not None
                and params[module_id].get(param) == 0
                and not modulated
            ):
                findings.append(
                    Finding(
                        "warning",
                        "level_at_zero",
                        f"{_name(spec, module_id)} has {param} at 0 on the way to the output: "
                        "it lets nothing through.",
                        f"Raise {module_id}.{param} with set_param.",
                        [module_id],
                    )
                )
        for port in in_english(spec).inputs:
            if (spec.type, port.id) in CLOSING_INPUTS and (module_id, port.id) not in inputs_used:
                findings.append(
                    Finding(
                        "error",
                        "closed_by_empty_input",
                        f"{_name(spec, module_id)} multiplies its signal by its {port.label} "
                        f"input ({port.id}), which has nothing connected: it lets nothing "
                        "through.",
                        f"Connect an envelope or a gate to {module_id}.{port.id} (Breath, the "
                        "envelope, for notes that start and stop).",
                        [module_id],
                    )
                )
    return findings


def _sequencer_findings(
    module_id: str, spec: ModuleSpec, values: dict[str, float]
) -> list[Finding]:
    length = round(values.get("length", SEQUENCER_STEPS))
    steps = [f"on{i}" for i in range(1, length + 1) if spec.param(f"on{i}") is not None]
    if steps and all(values.get(step, 1) < 0.5 for step in steps):
        return [
            Finding(
                "warning",
                "sequencer_silent",
                f"{_name(spec, module_id)} has every step off: its gate never opens.",
                f"Turn some steps on with set_param {module_id}.on1 = 1 (and so on).",
                [module_id],
            )
        ]
    return []


def _signal_findings(patch: Patch, specs: dict[str, ModuleSpec | None]) -> list[Finding]:
    findings: list[Finding] = []
    for cable in patch.cables:
        src, dst = specs.get(cable.from_.module), specs.get(cable.to.module)
        if src is None or dst is None:
            continue
        out = next((p for p in src.outputs if p.id == cable.from_.port), None)
        into = next((p for p in dst.inputs if p.id == cable.to.port), None)
        if out is None or into is None or out.signal == into.signal:
            continue
        findings.append(
            Finding(
                "info",
                "signal_mismatch",
                f"Cable {cable_key(cable)} brings a {out.signal} signal to an input that expects "
                f"{into.signal}. Allowed, as on a modular, and sometimes the point (audio rate "
                "modulation), but check it is meant.",
                "Keep it if intended; otherwise connect an output of the expected signal.",
                [cable.from_.module, cable.to.module],
            )
        )
    return findings
