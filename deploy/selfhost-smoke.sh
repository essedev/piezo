#!/usr/bin/env bash
# A stranger's first day with compose.selfhost.yml, under its own project and port: start, headers,
# what is reachable, the first account and a demo in Chromium (frontend/e2e-selfhost), an MCP
# client, a restart that keeps the data. Then it removes the stack with its volumes. Needs the
# frontend's dependencies (make install).
#
# The images are built from this checkout, or pulled when RELEASE names a published version:
#   RELEASE=1.2.0 deploy/selfhost-smoke.sh
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/checks.sh

export PIEZO_PORT=4697 PIEZO_VERSION=${RELEASE:-smoke} PIEZO_BACKEND=slim
unset PIEZO_URL
# --env-file: the .env of the checkout is the developer's, not part of what is tested.
compose() { docker compose -p piezo-selfhost-smoke -f compose.selfhost.yml --env-file /dev/null "$@"; }
BASE=http://localhost:$PIEZO_PORT

cleanup() {
	status=$?
	if [ "$status" -ne 0 ] || [ "$failures" -ne 0 ]; then
		compose logs --tail 40 || true
	fi
	compose down --volumes --remove-orphans >/dev/null 2>&1 || true
	exit "$status"
}
trap cleanup EXIT

browser() {
	if (cd frontend && PIEZO_E2E_URL=$BASE pnpm exec playwright test \
		--config playwright.selfhost.config.ts "$1"); then
		pass "browser: $1"
	else
		fail "browser: $1"
	fi
}

echo "start (project piezo-selfhost-smoke, images ${RELEASE:-built here})"
if [ -n "${RELEASE:-}" ]; then
	compose pull --quiet
	compose up --detach --wait --no-build
else
	compose up --detach --wait --build
fi

echo "checks on $BASE"
index=$(head_of "$BASE/")
expect "index.html is served" "$(status <<<"$index")" '^200$'
expect "index.html has COOP same-origin" "$(header cross-origin-opener-policy <<<"$index")" '^same-origin$'
expect "index.html has COEP require-corp" "$(header cross-origin-embedder-policy <<<"$index")" '^require-corp$'
expect "engine.wasm is application/wasm" \
	"$(head_of "$BASE/engine.wasm" | header content-type)" '^application/wasm$'
expect "/health through the proxy" "$(curl -s --max-time 10 "$BASE/health")" '"database":true'

ports=$(docker ps --filter label=com.docker.compose.project=piezo-selfhost-smoke --format '{{.Ports}}' |
	grep -oE '[^ ,]+->[0-9]+' || true)
expect "only the page is published, on this computer alone" "$ports" "^127\.0\.0\.1:$PIEZO_PORT->4695\$"
expect "the database refuses a connection without the generated password" \
	"$(compose exec -T -e PGPASSWORD=piezo backend python -c '
import asyncio, asyncpg
try:
    asyncio.run(asyncpg.connect("postgresql://piezo:piezo@db/piezo"))
    print("connected")
except asyncpg.InvalidPasswordError:
    print("refused")' 2>&1 | tail -1)" '^refused$'

served=$(curl -s --max-time 10 "$BASE/engine.wasm" | shasum -a 256 | cut -d' ' -f1)
expect "page and backend share one engine.wasm" \
	"$(compose exec -T backend sha256sum /app/engine/engine.wasm | cut -d' ' -f1)" "^$served\$"

# MCP: without a token the answer says where to get one, on this very address (PUBLIC_URL, and the
# Host check that would answer 421).
mcp=$(head_of "$BASE/mcp" -X POST -H 'Content-Type: application/json' --data '{}')
expect "/mcp asks for a token" "$(status <<<"$mcp")" '^401$'
expect "/mcp points to its OAuth metadata" "$(header www-authenticate <<<"$mcp")" \
	"$BASE/.well-known/oauth-protected-resource/mcp"
expect "/mcp refuses another Host" \
	"$(head_of "$BASE/mcp" -X POST -H 'Host: evil.example' -H 'Content-Type: application/json' --data '{}' | status)" '^421$'

first=$BASE/api/auth/first-account
expect "the first account is open" "$(curl -s --max-time 10 "$first")" '"open":true'
expect "another site cannot create it" "$(head_of "$first" -X POST -H 'Origin: https://evil.example' \
	-H 'Content-Type: application/json' --data '{}' | status)" '^403$'
browser first-start.spec.ts
expect "the first account is closed for good" "$(curl -s --max-time 10 "$first")" '"open":false'

echo "restart"
compose down >/dev/null 2>&1
compose up --detach --wait --no-build
browser after-restart.spec.ts

if [ "$failures" -ne 0 ]; then
	echo "selfhost-smoke: $failures check(s) failed"
	exit 1
fi
echo "selfhost-smoke: all checks passed"
