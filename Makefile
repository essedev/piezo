# piezo: engine (C++/Faust -> engine.wasm), frontend (Vite), backend (FastAPI), tests.
.PHONY: install engine dev dev-fe dev-be db-up db-migrate db-revision user-create test \
	test-engine test-frontend test-backend test-e2e lint format format-check typecheck build \
	check clean

ENGINE_BUILD := engine/build
ENGINE_WASM := $(ENGINE_BUILD)/engine.wasm
CXX_SOURCES := $(wildcard engine/src/*.h engine/src/*.cpp)
PY_SOURCES := engine/bindings/python engine/tests
PYTEST := uv run --no-project --with wasmtime==50.0.1 --with pytest pytest
RUFF := uvx ruff@0.15.2
BACKEND := cd backend && uv run

install:
	@for tool in faust emcc cmake uv node pnpm clang-format; do \
		command -v $$tool >/dev/null || { echo "manca $$tool (vedi README)"; exit 1; }; \
	done
	@command -v docker >/dev/null || { echo "manca docker (vedi README)"; exit 1; }
	cd frontend && pnpm install && pnpm exec playwright install chromium
	cd backend && uv sync

# Builds engine.wasm and hands it to the frontend. The only build of the engine.
engine:
	@test -f $(ENGINE_BUILD)/Makefile || emcmake cmake -S engine -B $(ENGINE_BUILD) -G "Unix Makefiles"
	cmake --build $(ENGINE_BUILD) -j 8
	cp $(ENGINE_WASM) frontend/public/engine.wasm

# The page needs the backend (login, API behind Vite's proxy): both run, Ctrl+C stops both.
dev:
	$(MAKE) -j 2 dev-be dev-fe

dev-fe: engine
	cd frontend && pnpm dev

# The backend reads the module catalog from engine.wasm and needs a migrated database.
dev-be: engine db-migrate
	$(BACKEND) uvicorn app.main:app --reload --port 4691

db-up:
	docker compose up -d --wait postgres

db-migrate: db-up
	$(BACKEND) alembic upgrade head

db-revision: db-migrate
	@test -n "$(msg)" || { echo 'uso: make db-revision msg="..."'; exit 1; }
	$(BACKEND) alembic revision --autogenerate -m "$(msg)"

# Registration is closed: accounts come from here. The password is asked without echo.
user-create: db-migrate
	@test -n "$(email)" -a -n "$(name)" || { echo 'uso: make user-create email=... name="..."'; exit 1; }
	$(BACKEND) python -m app.users.cli create --email "$(email)" --name "$(name)"

test: test-engine test-frontend test-backend test-e2e

# Same samples whatever the chunk size, and the same in Node (browser) and wasmtime (backend).
test-engine: engine
	node --test engine/tests/identity/identity.test.ts
	$(PYTEST) -q engine/tests/identity

# Frontend unit tests (Vitest), against the catalog of the built engine.
test-frontend: engine
	cd frontend && pnpm test

# Backend tests against the compose Postgres (their own _test database), catalog from engine.wasm.
test-backend: engine db-up
	$(BACKEND) pytest

# Playwright starts (or reuses) Vite and the backend; the setup project creates the E2E user.
test-e2e: engine db-migrate
	cd frontend && pnpm test:e2e

lint:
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

# Production (docker-compose.prod.yml, deploy/): one origin behind Caddy, variables in .env.
PROD := docker compose -f docker-compose.prod.yml
.PHONY: prod-build prod-up prod-down prod-logs prod-user-create prod-smoke

prod-build:
	$(PROD) build

# Builds, migrates (one-shot service) and starts, waiting until everything is healthy.
prod-up:
	$(PROD) up --detach --build --wait --wait-timeout 300

prod-down:
	$(PROD) down

prod-logs:
	$(PROD) logs --follow --tail 200

prod-user-create:
	@test -n "$(email)" -a -n "$(name)" || { echo 'uso: make prod-user-create email=... name="..."'; exit 1; }
	$(PROD) exec backend python -m app.users.cli create --email "$(email)" --name "$(name)"

# Builds and starts the production stack on localhost (project piezo-smoke, ports 4693 and
# 4694), checks headers, routes and the shared engine.wasm, then removes it with its volumes.
prod-smoke:
	deploy/smoke.sh
