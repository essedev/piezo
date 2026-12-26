# piezo: engine (C++/Faust -> engine.wasm), frontend (Vite), backend (FastAPI), tests.
.PHONY: install engine clap dev dev-fe dev-be db-up db-migrate db-revision user-create test \
	test-engine test-frontend test-backend test-e2e lint format format-check typecheck build \
	check clean

ENGINE_BUILD := engine/build
ENGINE_WASM := $(ENGINE_BUILD)/engine.wasm
# Every recipe goes through the shell. On the CI runner emsdk puts upstream/emscripten on PATH,
# with cmake/ and docker/ directories in it; make's own lookup for simple commands tries to
# execute those, the shell skips directories.
SHELL := /bin/bash
CXX_SOURCES := $(wildcard engine/src/*.h engine/src/*.cpp)
PY_SOURCES := engine/bindings/python engine/tests
PYTEST := uv run --no-project --with wasmtime==50.0.1 --with pytest pytest
RUFF := uvx ruff@0.15.2
BACKEND := cd backend && uv run

install:
	@missing=; for tool in faust emcc cmake uv node pnpm clang-format docker; do \
		command -v $$tool >/dev/null || missing="$$missing $$tool"; \
	done; \
	test -z "$$missing" || { echo "missing tools:$$missing (see the README)" >&2; exit 1; }
	@node -e 'process.exit(process.versions.node.split(".")[0] >= 24 ? 0 : 1)' \
		|| { echo "Node 24 or later is needed, this is $$(node --version)" >&2; exit 1; }
	cd frontend && pnpm install && pnpm exec playwright install chromium
	cd backend && uv sync

# Builds engine.wasm and hands it to the frontend. The only build of the engine.
engine:
	@test -f $(ENGINE_BUILD)/Makefile || emcmake cmake -S engine -B $(ENGINE_BUILD) -G "Unix Makefiles"
	cmake --build $(ENGINE_BUILD) -j 8
	cp $(ENGINE_WASM) frontend/public/engine.wasm

# The CLAP export the backend embeds renders with (backend/scripts/export_clap.py): checkpoint
# downloaded and verified, exported to ONNX, checked against torch, once; then only the cheap
# manifest check runs. Without it the backend works, but renders get no embedding.
CLAP_DIR := backend/models/clap
CLAP_READY := from pathlib import Path; from app.clap.encoder import check_manifest; \
	check_manifest(Path('models/clap'))
clap:
	@($(BACKEND) python -c "$(CLAP_READY)") 2>/dev/null \
		|| uv run --script backend/scripts/export_clap.py --out $(CLAP_DIR)

# The page needs the backend (login, API behind Vite's proxy): both run, Ctrl+C stops both.
dev:
	$(MAKE) -j 2 dev-be dev-fe

dev-fe: engine
	cd frontend && pnpm dev

# The backend reads the module catalog from engine.wasm and needs a migrated database.
dev-be: engine clap db-migrate
	$(BACKEND) uvicorn app.main:app --reload --port 4691

db-up:
	docker compose up -d --wait postgres

db-migrate: db-up
	$(BACKEND) alembic upgrade head

db-revision: db-migrate
	@test -n "$(msg)" || { echo 'usage: make db-revision msg="..."'; exit 1; }
	$(BACKEND) alembic revision --autogenerate -m "$(msg)"

# Registration is closed: accounts come from here. The password is asked without echo.
user-create: db-migrate
	@test -n "$(email)" -a -n "$(name)" || { echo 'usage: make user-create email=... name="..."'; exit 1; }
	$(BACKEND) python -m app.users.cli create --email "$(email)" --name "$(name)"

test: test-engine test-frontend test-backend test-e2e

# Same samples whatever the chunk size, and the same in Node (browser) and wasmtime (backend).
test-engine: engine
	node --test engine/tests/identity/identity.test.ts engine/tests/modules/modules.test.ts engine/tests/modules/displays.test.ts engine/tests/modules/analysis.test.ts engine/tests/modules/listening.test.ts engine/tests/modules/study.test.ts
	$(PYTEST) -q engine/tests/identity

# Frontend unit tests (Vitest), against the catalog of the built engine.
test-frontend: engine
	cd frontend && pnpm test

# Backend tests against the compose Postgres (their own _test database), catalog from engine.wasm,
# embeddings from the real CLAP export.
test-backend: engine clap db-up
	$(BACKEND) pytest

# Playwright starts (or reuses) Vite and the backend; the setup project creates the E2E user.
test-e2e: engine db-migrate
	cd frontend && pnpm test:e2e

lint:
	python3 scripts/check-prose.py .
	cd frontend && pnpm lint
	$(RUFF) check $(PY_SOURCES)
	$(BACKEND) ruff check .

format:
	cd frontend && pnpm format
	clang-format -i $(CXX_SOURCES)
	$(RUFF) format $(PY_SOURCES)
	$(BACKEND) ruff format .
	$(BACKEND) ruff check --select I --fix .

format-check:
	cd frontend && pnpm format:check
	clang-format --dry-run --Werror $(CXX_SOURCES)
	$(RUFF) format --check $(PY_SOURCES)
	$(BACKEND) ruff format --check .

typecheck:
	cd frontend && pnpm typecheck
	$(BACKEND) mypy

build: engine
	cd frontend && pnpm build

check: format-check lint typecheck build test

clean:
	rm -rf $(ENGINE_BUILD) frontend/dist frontend/public/engine.wasm

# Production is deployed by .github/workflows/deploy.yml on every push to main. prod-* run the same
# stack here, images built locally, behind a stand-in for the server's shared proxy on
# https://localhost:4694 (deploy/docker-compose.local.yml); terra-* act on the production server
# (`terra`, a host of the maintainer's SSH configuration).
PROD := docker compose -p piezo-prod -f docker-compose.prod.yml -f deploy/docker-compose.local.yml \
	--env-file deploy/smoke.env
TERRA_APP := cd ~/apps/piezo && docker compose
.PHONY: selfhost-smoke prod-build prod-up prod-down prod-logs prod-user-create prod-smoke terra-logs \
	terra-user-create terra-embed-missing terra-refresh-features

prod-build:
	$(PROD) build

# Builds, migrates (one-shot service) and starts, waiting until everything is healthy.
prod-up:
	$(PROD) up --detach --build --wait --wait-timeout 300

# Stops the local stack and drops its volumes: the local database is throwaway.
prod-down:
	$(PROD) down --volumes --remove-orphans

prod-logs:
	$(PROD) logs --follow --tail 200

prod-user-create:
	@test -n "$(email)" -a -n "$(name)" || { echo 'usage: make prod-user-create email=... name="..."'; exit 1; }
	$(PROD) exec backend python -m app.users.cli create --email "$(email)" --name "$(name)"

# Builds and starts the stack under its own project (piezo-smoke), checks headers, routes, the
# client address and the shared engine.wasm through both proxies, then removes it with its volumes.
prod-smoke:
	deploy/smoke.sh

# compose.selfhost.yml as a stranger starts it, under its own project (piezo-selfhost-smoke) and
# port: the first account and a demo in Chromium, an MCP client, a restart; then it takes that
# stack down with its volumes.
selfhost-smoke:
	deploy/selfhost-smoke.sh

terra-logs:
	ssh terra '$(TERRA_APP) logs --follow --tail 200'

# An account in production (registration is closed); the password is asked without echo.
terra-user-create:
	@test -n "$(email)" -a -n "$(name)" || { echo 'usage: make terra-user-create email=... name="..."'; exit 1; }
	ssh -t terra "$(TERRA_APP) exec backend python -m app.users.cli create --email $$(printf %q '$(email)') --name $$(printf %q '$(name)')"

# CLAP embeddings of the renders that have none (made while the model was missing, or by an older
# model). A one-off container of the backend image, with its own memory limit: the model loads
# again there, and the running backend keeps its own.
terra-embed-missing:
	ssh terra '$(TERRA_APP) run --rm --no-deps backend python -m app.render.cli embed-missing'

# Features measured again from the stored audio, for the renders of an older FEATURES_VERSION.
terra-refresh-features:
	ssh terra '$(TERRA_APP) run --rm --no-deps backend python -m app.render.cli refresh-features'
