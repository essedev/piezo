#!/usr/bin/env bash
# Builds and starts the production stack locally under its own compose project: the images of
# docker-compose.prod.yml built here, behind a stand-in for terra's Caddy on https://localhost:4694
# (deploy/docker-compose.local.yml). Checks what the browser and the backend need from the two
# proxies, then tears it down with its volumes. The dev compose (project "piezo") is never touched.
set -euo pipefail
cd "$(dirname "$0")/.."

compose() {
	docker compose -p piezo-smoke -f docker-compose.prod.yml -f deploy/docker-compose.local.yml \
		--env-file deploy/smoke.env "$@"
}
BASE=https://localhost:4694
ORIGIN=$BASE
failures=0

cleanup() {
	status=$?
	if [ "$status" -ne 0 ] || [ "$failures" -ne 0 ]; then
		compose logs --tail 40 || true
	fi
	compose down --volumes --remove-orphans >/dev/null 2>&1 || true
	exit "$status"
}
trap cleanup EXIT

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }
expect() { # description, actual, expected (extended regex)
	if [[ "$2" =~ $3 ]]; then pass "$1"; else fail "$1 (got: ${2:-nothing})"; fi
}
# Status and headers of a request, lowercased header names: `head_of URL [curl args...]`.
head_of() { local url=$1; shift; curl -sk --max-time 10 -o /dev/null -D - "$@" "$url" | tr -d '\r'; }
header() { grep -i "^$1:" | head -1 | cut -d' ' -f2- || true; }
status() { head -1 | cut -d' ' -f2; }

echo "build and start (project piezo-smoke)"
compose up --detach --build --wait --wait-timeout 300

echo "checks on $BASE"
index=$(head_of "$BASE/")
expect "index.html is served" "$(status <<<"$index")" '^200$'
expect "index.html is HTML" "$(header content-type <<<"$index")" '^text/html'
expect "index.html has COOP same-origin" "$(header cross-origin-opener-policy <<<"$index")" '^same-origin$'
expect "index.html has COEP require-corp" "$(header cross-origin-embedder-policy <<<"$index")" '^require-corp$'
expect "index.html is revalidated" "$(header cache-control <<<"$index")" '^no-cache$'

route=$(head_of "$BASE/una/rotta/della/pagina")
expect "SPA fallback serves the page" "$(status <<<"$route") $(header content-type <<<"$route")" '^200 text/html'

wasm=$(head_of "$BASE/engine.wasm")
expect "engine.wasm is served" "$(status <<<"$wasm")" '^200$'
expect "engine.wasm is application/wasm" "$(header content-type <<<"$wasm")" '^application/wasm$'
expect "engine.wasm has COEP require-corp" "$(header cross-origin-embedder-policy <<<"$wasm")" '^require-corp$'

asset=$(curl -sk --max-time 10 "$BASE/" | grep -oE '/assets/[^"]+\.js' | head -1 || true)
if [ -n "$asset" ]; then
	hashed=$(head_of "$BASE$asset")
	expect "hashed asset is cached forever" "$(header cache-control <<<"$hashed")" 'immutable'
else
	fail "index.html links a hashed /assets/*.js"
fi
expect "missing hashed asset is 404, not the page" "$(head_of "$BASE/assets/missing-0000.js" | status)" '^404$'

health=$(curl -sk --max-time 10 "$BASE/health")
expect "/health through the proxy" "$health" '"status":"ok".*"database":true'
expect "/api/me without a session is 401" "$(head_of "$BASE/api/me" | status)" '^401$'

# M4 routes: a JSON answer from FastAPI (404 until M4) proves they reach the backend, not the page.
for path in /mcp /authorize /.well-known/oauth-authorization-server; do
	answer=$(head_of "$BASE$path" -X POST -H 'Content-Type: application/json' --data '{}')
	expect "$path reaches the backend" "$(header content-type <<<"$answer")" '^application/json'
done

# The WebSocket upgrade crosses both proxies and reaches uvicorn, which accepts and then closes a
# socket without a session. The page would answer 200 with HTML, a broken upgrade 502.
ws=$(head_of "$BASE/ws/live" --http1.1 \
	-H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
	-H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H "Origin: $ORIGIN" || true)
expect "/ws/live upgrade reaches the backend" "$(status <<<"$ws")" '^101$'

# An account from the CLI inside the container, then the page login through the proxy: proves
# ALLOWED_ORIGINS (CSRF check) and COOKIE_SECURE for the public origin.
printf 'smoke-password-1234\n' | compose exec -T backend \
	python -m app.users.cli create --email smoke@piezo.test --name Smoke --password-stdin >/dev/null
login=$(head_of "$BASE/api/auth/login" -X POST -H "Origin: $ORIGIN" \
	-H 'Content-Type: application/json' \
	--data '{"email":"smoke@piezo.test","password":"smoke-password-1234"}')
expect "login through the proxy" "$(status <<<"$login")" '^200$'
expect "session cookie is Secure and HttpOnly" "$(header set-cookie <<<"$login")" \
	'HttpOnly.*Secure|Secure.*HttpOnly'
foreign=$(head_of "$BASE/api/auth/login" -X POST -H 'Origin: https://evil.example' \
	-H 'Content-Type: application/json' --data '{"email":"x@y.z","password":"x"}')
expect "login from another origin is refused" "$(status <<<"$foreign")" '^403$'

# Bit-identical sound: the page and the backend must hold the very same engine.wasm.
served=$(curl -sk --max-time 10 "$BASE/engine.wasm" | shasum -a 256 | cut -d' ' -f1)
backend=$(compose exec -T backend sha256sum /app/engine/engine.wasm | cut -d' ' -f1)
expect "page and backend share one engine.wasm ($served)" "$backend" "^$served\$"

# The client address the backend sees (access log, login throttle) is the visitor's: on terra
# Cloudflare's CF-Connecting-IP, read by the proxy, never an X-Forwarded-For the visitor wrote.
curl -sk --max-time 10 -o /dev/null "$BASE/api/me?probe=cf" \
	-H 'CF-Connecting-IP: 203.0.113.7' -H 'X-Forwarded-For: 198.51.100.66'
curl -sk --max-time 10 -o /dev/null "$BASE/api/me?probe=xff" -H 'X-Forwarded-For: 198.51.100.66'
logs=$(compose logs backend 2>/dev/null)
line=$(grep 'probe=cf' <<<"$logs" | tail -1 || true)
expect "backend sees the client from CF-Connecting-IP" "$line" '203\.0\.113\.7:'
line=$(grep 'probe=xff' <<<"$logs" | tail -1 || true)
if [ -n "$line" ] && [[ "$line" != *198.51.100.66* ]]; then
	pass "a forged X-Forwarded-For is ignored"
else
	fail "a forged X-Forwarded-For is ignored: ${line:-no log line}"
fi
expect "backend runs as a non-root user" "$(compose exec -T backend id -u)" '^[1-9][0-9]*$'

if [ "$failures" -ne 0 ]; then
	echo "prod-smoke: $failures check(s) failed"
	exit 1
fi
echo "prod-smoke: all checks passed"
