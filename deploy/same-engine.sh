#!/usr/bin/env bash
# Checks that every given image, backend or proxy, carries the same engine.wasm on linux/amd64 and
# on linux/arm64: the same patch must give the same samples on every computer. Nothing is run from
# the images, so no emulation is needed. Used by .github/workflows/release.yml.
#
#   deploy/same-engine.sh <image>...
set -euo pipefail

expected=
for image in "$@"; do
	for platform in linux/amd64 linux/arm64; do
		container=$(docker create --quiet --pull "${PULL:-missing}" --platform "$platform" "$image")
		# The backend keeps it in engine/, the proxy serves it from /srv.
		sum=$({ docker cp "$container:/app/engine/engine.wasm" - 2>/dev/null ||
			docker cp "$container:/srv/engine.wasm" -; } | tar -xO | sha256sum | cut -d' ' -f1)
		docker rm "$container" >/dev/null
		echo "$sum  $image ($platform)"
		expected=${expected:-$sum}
		if [ "$sum" != "$expected" ]; then
			echo "engine.wasm differs: $image ($platform)" >&2
			exit 1
		fi
	done
done
