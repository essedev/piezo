# /// script
# requires-python = ">=3.14"
# dependencies = [
#   "huggingface-hub>=1.0",
#   "numpy>=2.5.5",
#   "onnx==1.23.2",
#   "onnxruntime==1.32.0",
#   "tokenizers==0.23.3",
#   "torch==2.15.0",
#   "transformers==5.23.0",
# ]
#
# [tool.uv.sources]
# torch = { index = "pytorch-cpu", marker = "sys_platform == 'linux'" }
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Exports LAION's CLAP (laion/clap-htsat-unfused) to ONNX for the backend, which runs it with
onnxruntime and no torch (docs/ARCHITECTURE.md#Decisioni chiave).

    uv run --script backend/scripts/export_clap.py --out backend/models/clap

`make clap` runs it in development and a stage of deploy/Dockerfile in production. It downloads
the checkpoint at a pinned revision and checks every file against its SHA-256, exports the audio
and the text encoder, then checks the backend's own pipeline (app/clap) against transformers on
torch before moving the files into place. Nothing is installed if the check fails. With an
up-to-date export already in --out it does nothing. --reference writes the torch embeddings of
the probes to tests/data/clap_reference.json, which the tests compare with, without torch.
"""

import argparse
import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import numpy as np  # noqa: E402
import torch  # noqa: E402
import transformers  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
from transformers import ClapModel, ClapProcessor  # noqa: E402

from app.clap import EMBEDDING_MODEL, EXPORT_VERSION, MODEL_ID, REVISION, encoder, mel  # noqa: E402
from tests.clap_reference import MIN_COSINE, PROBE_TEXTS, REFERENCE, probe_signals  # noqa: E402

# The checkpoint at REVISION, as Hugging Face serves it (the weights are the LFS oid).
CHECKPOINT_SHA256 = {
    "config.json": "9efb9557bc804f2ca6e394486af2e45dfed0b18554909735a99c6220b84e4288",
    "preprocessor_config.json": "9739f58296aa6f9ac18008fd0150fb2649bc554985fbde86d0a4041c882ac753",
    "pytorch_model.bin": "1cd3c601bc4afe0fa87be3de4c13dd2cfadd249fac1e29acf74a9b296c3219bb",
    "tokenizer.json": "77ef92283d67f0d97e1454909a964afcbfa2019f0fb9f18f8e88d5c25c3ba729",
    "tokenizer_config.json": "377f91458f7729a4574a84c77bdce67dbc3c58c1a345a29bbf8c4eb1307948a3",
    "special_tokens_map.json": "06e405a36dfe4b9604f484f6a1e619af1a7f7d09e34a8555eb0b77b66318067f",
    "vocab.json": "ed19656ea1707df69134c4af35c8ceda2cc9860bf2c3495026153a133670ab5e",
    "merges.txt": "fe36cab26d4f4421ed725e10a2e9ddb7f799449c603a96e7f29b5a3c82a95862",
}
OPSET = 18


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def download() -> Path:
    """The checkpoint's folder, every file verified."""
    folder: Path | None = None
    for name, expected in CHECKPOINT_SHA256.items():
        path = Path(hf_hub_download(MODEL_ID, name, revision=REVISION))
        if sha256(path) != expected:
            sys.exit(f"{name}: SHA-256 differs from the pinned one, refusing the checkpoint")
        folder = path.parent
    assert folder is not None
    return folder


class AudioBranch(torch.nn.Module):
    def __init__(self, model: ClapModel) -> None:
        super().__init__()
        self.model = model

    def forward(self, input_features: torch.Tensor) -> torch.Tensor:
        return self.model.get_audio_features(input_features=input_features).pooler_output


class TextBranch(torch.nn.Module):
    def __init__(self, model: ClapModel) -> None:
        super().__init__()
        self.model = model

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
        out = self.model.get_text_features(input_ids=input_ids, attention_mask=attention_mask)
        return out.pooler_output


def export(model: ClapModel, processor: ClapProcessor, folder: Path) -> None:
    features = torch.from_numpy(mel.features(probe_signals()["sweep"]))
    tokens = processor.tokenizer(PROBE_TEXTS[:2], return_tensors="pt", padding=True)
    for name, branch, args, inputs in [
        ("audio", AudioBranch(model), (features,), ["input_features"]),
        (
            "text",
            TextBranch(model),
            (tokens["input_ids"], tokens["attention_mask"]),
            ["input_ids", "attention_mask"],
        ),
    ]:
        axes: dict[str, dict[int, str]] = {"input_features": {0: "batch"}}
        if name == "text":
            axes = {key: {0: "batch", 1: "tokens"} for key in inputs}
        # The TorchScript exporter: its graph is the one measured in docs/ARCHITECTURE.md.
        torch.onnx.export(
            branch,
            args,
            folder / f"{name}.onnx",
            input_names=inputs,
            output_names=["embedding"],
            dynamic_axes=axes,
            opset_version=OPSET,
            dynamo=False,
        )


def unit(vectors: np.ndarray) -> np.ndarray:
    return vectors / np.linalg.norm(vectors, axis=-1, keepdims=True)


def torch_audio(model: ClapModel, processor: ClapProcessor, mono: np.ndarray) -> np.ndarray:
    """transformers on torch, window by window like app/clap/mel.py."""
    windows = []
    for start in mel.window_starts(len(mono)):
        window = mono[start : start + mel.WINDOW_SAMPLES]
        inputs = processor(audio=window, sampling_rate=mel.SAMPLE_RATE, return_tensors="pt")
        windows.append(model.get_audio_features(**inputs).pooler_output.numpy()[0])
    return unit(unit(np.stack(windows)).mean(axis=0))


def references(model: ClapModel, processor: ClapProcessor) -> dict[str, list[float]]:
    result = {}
    with torch.no_grad():
        for name, signal in probe_signals().items():
            result[f"audio:{name}"] = torch_audio(model, processor, signal).tolist()
        tokens = processor.tokenizer(PROBE_TEXTS, return_tensors="pt", padding=True)
        texts = unit(model.get_text_features(**tokens).pooler_output.numpy())
    for text, vector in zip(PROBE_TEXTS, texts, strict=True):
        result[f"text:{text}"] = vector.tolist()
    return result


def check(folder: Path, expected: dict[str, list[float]]) -> float:
    """The lowest cosine between the backend's pipeline and torch; exits below MIN_COSINE."""
    clap = encoder.Clap(folder)
    got = {
        f"audio:{name}": clap.embed_audio(signal, mel.SAMPLE_RATE)
        for name, signal in probe_signals().items()
    }
    # One at a time and as a padded batch: both must match.
    for text, vector in zip(PROBE_TEXTS, clap.embed_texts(PROBE_TEXTS), strict=True):
        got[f"text:{text}"] = vector
        got[f"text1:{text}"] = clap.embed_texts([text])[0]
    worst = 1.0
    for key, vector in got.items():
        reference = np.array(expected[key.replace("text1:", "text:")])
        cosine = float(np.dot(reference, vector))
        worst = min(worst, cosine)
        if cosine < MIN_COSINE:
            sys.exit(f"{key}: cosine {cosine:.7f} with torch, below {MIN_COSINE}")
    return worst


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--reference", action="store_true", help="write the torch embeddings")
    parser.add_argument("--force", action="store_true", help="export even if up to date")
    args = parser.parse_args()
    out: Path = args.out.resolve()
    if not (args.force or args.reference):
        try:
            encoder.check_manifest(out)
            print(f"CLAP export in {out} is up to date")
            return
        except encoder.ClapUnavailable:
            pass

    checkpoint = download()
    torch.manual_seed(0)
    model = ClapModel.from_pretrained(checkpoint).eval()
    processor = ClapProcessor.from_pretrained(checkpoint)
    expected = references(model, processor)
    if args.reference:
        REFERENCE.parent.mkdir(parents=True, exist_ok=True)
        rounded = {k: [round(x, 7) for x in v] for k, v in expected.items()}
        # One vector per line: a diff of the file shows which probes changed.
        lines = ",\n".join(f"  {json.dumps(k)}: {json.dumps(v)}" for k, v in rounded.items())
        name = json.dumps(EMBEDDING_MODEL)
        REFERENCE.write_text(f'{{\n "model": {name},\n "embeddings": {{\n{lines}\n }}\n}}\n')
        print(f"wrote {REFERENCE}")

    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix=".clap-") as tmp:
        staging = Path(tmp)
        export(model, processor, staging)
        shutil.copyfile(checkpoint / "tokenizer.json", staging / "tokenizer.json")
        manifest: dict[str, Any] = {
            "model": MODEL_ID,
            "revision": REVISION,
            "export_version": EXPORT_VERSION,
            "torch": torch.__version__,
            "transformers": transformers.__version__,
            "opset": OPSET,
            "sha256": {
                name: sha256(staging / name)
                for name in ("audio.onnx", "text.onnx", "tokenizer.json")
            },
        }
        (staging / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        worst = check(staging, expected)
        # TemporaryDirectory makes it private; the backend may run as another user.
        staging.chmod(0o755)
        if out.exists():
            shutil.rmtree(out)
        staging.rename(out)
        # TemporaryDirectory's cleanup expects its folder: give it an empty one back.
        staging.mkdir()
    print(f"CLAP exported to {out}: lowest cosine with torch {worst:.7f}")


if __name__ == "__main__":
    main()
