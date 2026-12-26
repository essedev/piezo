# shellcheck shell=bash
# What the smoke tests of the stacks share (deploy/smoke.sh, deploy/selfhost-smoke.sh): a check
# prints its outcome and counts, so one failure does not hide the next ones.
failures=0

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }
expect() { # description, actual, expected (extended regex)
	if [[ "$2" =~ $3 ]]; then pass "$1"; else fail "$1 (got: ${2:-nothing})"; fi
}
# Status and headers of a request, lowercased header names: `head_of URL [curl args...]`.
head_of() { local url=$1; shift; curl -sk --max-time 10 -o /dev/null -D - "$@" "$url" | tr -d '\r'; }
header() { grep -i "^$1:" | head -1 | cut -d' ' -f2- || true; }
status() { head -1 | cut -d' ' -f2; }
