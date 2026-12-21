#!/usr/bin/env bash
# Inside the container: replace /work's source with the tar on stdin (the files git sees on the
# Mac), install dependencies when package-lock.json changed, then run the command given.
set -euo pipefail
cd /work

# Remove the previous copy but keep what a Mac checkout keeps between commands: node_modules
# (npm ci would reinstall them all) and build output (dist/, the cockpit's build in
# control-plane/public/), so `npm test` runs without a build first, as it does on the Mac.
keep=(-name node_modules -o -name dist -o -path ./packages/control-plane/public)
find . -mindepth 1 \( "${keep[@]}" \) -prune -o -type f -print0 | xargs -0 -r rm -f
find . -depth -mindepth 1 -type d -empty -not \( "${keep[@]}" \) -not -path '*/node_modules/*' -not -path '*/dist/*' -not -path './packages/control-plane/public/*' -delete
tar -xf - --no-same-owner

lock_hash=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ ! -f node_modules/.magi-lock-hash ] || [ "$(cat node_modules/.magi-lock-hash)" != "$lock_hash" ]; then
	echo "[linux] package-lock.json changed: npm ci"
	npm ci --no-audit --no-fund --loglevel=error
	echo "$lock_hash" >node_modules/.magi-lock-hash
fi

exec "$@"
