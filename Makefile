# piezo: engine (C++/Faust -> engine.wasm), frontend (Vite), tests.
.PHONY: install engine dev dev-fe test test-engine test-frontend test-e2e lint format format-check typecheck build check clean

ENGINE_BUILD := engine/build
ENGINE_WASM := $(ENGINE_BUILD)/engine.wasm
CXX_SOURCES := $(wildcard engine/src/*.h engine/src/*.cpp)
PY_SOURCES := engine/bindings/python engine/tests
PYTEST := uv run --no-project --with wasmtime==50.0.1 --with pytest pytest
RUFF := uvx ruff@0.15.2

install:
	@for tool in faust emcc cmake uv node pnpm clang-format; do \
		command -v $$tool >/dev/null || { echo "manca $$tool (vedi README)"; exit 1; }; \
	done
	cd frontend && pnpm install && pnpm exec playwright install chromium

# Builds engine.wasm and hands it to the frontend. The only build of the engine.
engine:
	@test -f $(ENGINE_BUILD)/Makefile || emcmake cmake -S engine -B $(ENGINE_BUILD) -G "Unix Makefiles"
	cmake --build $(ENGINE_BUILD) -j 8
	cp $(ENGINE_WASM) frontend/public/engine.wasm

dev: engine dev-fe

dev-fe:
	cd frontend && pnpm dev

test: test-engine test-frontend test-e2e

# Same samples whatever the chunk size, and the same in Node (browser) and wasmtime (backend).
test-engine: engine
	node --test engine/tests/identity/identity.test.ts
	$(PYTEST) -q engine/tests/identity

# Patch operations and history, against the catalog of the built engine.
test-frontend: engine
	cd frontend && pnpm test

test-e2e: engine
	cd frontend && pnpm test:e2e

lint:
	cd frontend && pnpm lint
	$(RUFF) check $(PY_SOURCES)

format:
	cd frontend && pnpm format
	clang-format -i $(CXX_SOURCES)
	$(RUFF) format $(PY_SOURCES)

format-check:
	cd frontend && pnpm format:check
	clang-format --dry-run --Werror $(CXX_SOURCES)
	$(RUFF) format --check $(PY_SOURCES)

typecheck:
	cd frontend && pnpm typecheck

build: engine
	cd frontend && pnpm build

check: format-check lint typecheck build test

clean:
	rm -rf $(ENGINE_BUILD) frontend/dist frontend/public/engine.wasm
