# syntax=docker/dockerfile:1.7
# The images of piezo, built from the repo root: production's by .github/workflows/deploy.yml (and
# locally by docker-compose.prod.yml with deploy/docker-compose.local.yml), the self-hosted ones by
# .github/workflows/release.yml or, without a release, by compose.selfhost.yml on the spot:
#   proxy    Caddy with the built page (static files, COOP/COEP) in front of the backend, plain
#            HTTP on 4695 behind the server's shared proxy, or on a localhost port when self-hosted
#   backend  FastAPI + uvicorn, also used one-shot for `alembic upgrade head`; with the CLAP model
#            by default (BACKEND_VARIANT=clap), without its 620 MB with BACKEND_VARIANT=slim
# Both take engine.wasm from the same `engine` stage: browser and backend must run the very
# same binary (bit-identical sound), so the engine is built once, here, with a pinned toolchain.
# The stages whose output runs on any processor (engine.wasm, the page, the ONNX model) are pinned
# to $BUILDPLATFORM: a build for two architectures runs them once, natively, and both images
# carry the same files.

ARG EMSDK_VERSION=7.0.0
ARG FAUST_VERSION=2.88.0
ARG FAUST_SHA256=e4e175cf236924b5b7d4784cbb8c50cc01e211159e169655dd9e6d8f92b871d9
ARG NODE_IMAGE=node:24.22.3-trixie-slim
ARG PNPM_VERSION=11.17.0
ARG PYTHON_IMAGE=python:3.14.10-slim-trixie
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.10.2
ARG CADDY_IMAGE=caddy:2.11.9-alpine
# clap or slim: which `runtime-*` stage the backend starts from.
ARG BACKEND_VARIANT=clap

FROM ${UV_IMAGE} AS uv
FROM --platform=$BUILDPLATFORM ${UV_IMAGE} AS uv-build

# Faust compiler, from the release tarball (checksum pinned). Only the C++ backend matters:
# the DSP blocks become C++ that emcc compiles with the rest of the engine. The "regular" targets
# minus the OSC and HTTP libraries, which piezo does not use and which want extra system packages.
FROM --platform=$BUILDPLATFORM emscripten/emsdk:${EMSDK_VERSION} AS faust
ARG FAUST_VERSION
ARG FAUST_SHA256
RUN curl -fsSL -o /tmp/faust.tar.gz \
      "https://github.com/grame-cncm/faust/releases/download/${FAUST_VERSION}/faust-${FAUST_VERSION}.tar.gz" \
 && echo "${FAUST_SHA256}  /tmp/faust.tar.gz" | sha256sum -c - \
 && mkdir /tmp/faust && tar xzf /tmp/faust.tar.gz -C /tmp/faust --strip-components=1 \
 && sed -E 's/(INCLUDE_(OSC|HTTP) +)ON/\1OFF/' /tmp/faust/build/targets/regular.cmake \
      > /tmp/faust/build/targets/compiler.cmake \
 && make -C /tmp/faust/build cmake BACKENDS=light.cmake TARGETS=compiler.cmake \
 && cmake --build /tmp/faust/build/faustdir -j"$(nproc)" \
 && make -C /tmp/faust/build install PREFIX=/opt/faust \
 && rm -rf /tmp/faust /tmp/faust.tar.gz \
 && /opt/faust/bin/faust --version

# engine.wasm: the same CMake build as `make engine`, with the same Emscripten as development.
FROM --platform=$BUILDPLATFORM emscripten/emsdk:${EMSDK_VERSION} AS engine
COPY --from=faust /opt/faust /opt/faust
ENV PATH=/opt/faust/bin:${PATH}
WORKDIR /src
COPY engine/CMakeLists.txt engine/
COPY engine/src engine/src
COPY engine/modules/*.dsp engine/modules/piezo.lib engine/modules/
RUN emcmake cmake -S engine -B build -G "Unix Makefiles" \
 && cmake --build build -j"$(nproc)" \
 && sha256sum build/engine.wasm

# The page: Vite build with the engine of the stage above in public/.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS frontend
ARG PNPM_VERSION
RUN npm install --global "pnpm@${PNPM_VERSION}"
WORKDIR /src/frontend
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
COPY frontend/ ./
COPY engine/bindings/js ../engine/bindings/js
COPY engine/modules/docs ../engine/modules/docs
COPY engine/modules/labels.en.json ../engine/modules/labels.en.json
COPY patches/demos ../patches/demos
# `tsc -b` also checks the tests, and the shared ones import the cases in contracts/.
COPY contracts ../contracts
COPY --from=engine /src/build/engine.wasm public/engine.wasm
RUN pnpm build

FROM ${CADDY_IMAGE} AS proxy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=frontend /src/frontend/dist /srv
COPY LICENSE THIRD_PARTY_NOTICES.md /srv/
COPY licenses /srv/licenses
EXPOSE 4695
# The page itself, not the admin endpoint: a proxy that answers but cannot serve /srv is down.
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:4695/"]

# CLAP for the backend's embeddings (docs/ARCHITECTURE.md#Key decisions): the checkpoint at a
# pinned revision, every file checked by SHA-256, exported to ONNX and checked against torch by
# the same script as `make clap`. Only the ONNX files move on: torch stays in this stage. The
# registry cache keeps it, so it runs again only when the script, app/clap or the probes change.
FROM --platform=$BUILDPLATFORM ${PYTHON_IMAGE} AS clap
COPY --from=uv-build /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /src/backend
COPY backend/scripts/export_clap.py scripts/
COPY backend/app/__init__.py app/
COPY backend/app/clap app/clap
COPY backend/tests/__init__.py backend/tests/clap_reference.py tests/
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=cache,target=/root/.cache/huggingface \
    uv run --script scripts/export_clap.py --out /models/clap

# Backend dependencies in a venv, built apart so the runtime image carries no uv.
FROM ${PYTHON_IMAGE} AS backend-deps
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project

FROM ${PYTHON_IMAGE} AS runtime-slim
RUN groupadd --system --gid 10001 piezo \
 && useradd --system --uid 10001 --gid piezo --no-create-home --home-dir /app piezo
WORKDIR /app

# First and alone: 620 MB that change only with the model, a layer the server keeps across deploys.
FROM runtime-slim AS runtime-clap
COPY --from=clap /models/clap /app/models/clap

FROM runtime-${BACKEND_VARIANT} AS backend
COPY --from=backend-deps /app/.venv /app/.venv
COPY backend/alembic.ini ./
COPY backend/alembic alembic
COPY backend/app app
COPY engine/bindings/python engine/bindings/python
# The Studio pages and the English names of the modules: the MCP server hands them to the LLM.
COPY engine/modules/docs engine/modules/docs
COPY engine/modules/labels.en.json engine/modules/labels.en.json
# The demos the page and the MCP server list and open (patches/demos, shared with the page), and
# the voices and songs piezo comes with.
COPY patches/demos patches/demos
COPY patches/voices patches/voices
COPY patches/songs patches/songs
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY licenses licenses
COPY --from=engine /src/build/engine.wasm engine/engine.wasm
RUN /app/.venv/bin/python -m compileall -q app alembic engine/bindings/python
ENV PATH=/app/.venv/bin:${PATH} \
    PYTHONUNBUFFERED=1 \
    ENGINE_WASM=/app/engine/engine.wasm \
    ENGINE_BINDINGS=/app/engine/bindings/python \
    MODULE_DOCS=/app/engine/modules/docs \
    MODULE_LABELS=/app/engine/modules/labels.en.json \
    DEMOS_DIR=/app/patches/demos \
    VOICES_DIR=/app/patches/voices \
    SONGS_DIR=/app/patches/songs \
    CLAP_DIR=/app/models/clap \
    FORWARDED_ALLOW_IPS=127.0.0.1
USER piezo
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"]
# One worker on purpose: the live session hub lives in this process (docs/features/live-session.md).
# --proxy-headers trusts X-Forwarded-* only from FORWARDED_ALLOW_IPS (the proxy network in compose).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", \
     "--proxy-headers", "--timeout-graceful-shutdown", "10", "--no-server-header"]
