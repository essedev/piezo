"""CLAP: audio and text embeddings in one space, to search moments by description and measure how
close a render is to an intent (docs/ARCHITECTURE.md#Decisioni chiave).

LAION's clap-htsat-unfused exported to ONNX (scripts/export_clap.py) and run with onnxruntime:
no torch in the backend. This package imports nothing else of the app, so the export script can
check the very code the backend runs against the torch reference.
"""

MODEL_ID = "laion/clap-htsat-unfused"
REVISION = "8fa0f1c6d0433df6e97c127f64b2a1d6c0dcda8a"
# Raised when the export or the windowing changes what an embedding is: old vectors are then
# computed again (app/render/embedding.py), as vectors of two pipelines are not comparable.
EXPORT_VERSION = 1
EMBEDDING_MODEL = f"{MODEL_ID}@{REVISION[:12]}/{EXPORT_VERSION}"
"""What is stored next to each embedding: only vectors of the same model are compared."""
DIMENSIONS = 512
