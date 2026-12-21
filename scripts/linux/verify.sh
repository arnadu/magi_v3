#!/usr/bin/env bash
# Run the repository's checks on Linux from a Mac: by default `npm run verify`, as CI and the
# pre-push hook do. Any other command runs instead, e.g.
#   bash scripts/linux/verify.sh npm test -- packages/agent-runtime-worker/tests/job-runner.unit.test.ts
#
# Needs a Docker engine (Colima: `colima start`). The working tree is sent as the files git sees
# (tracked, and untracked but not ignored) plus .git, so ignored files (secrets.env, .env,
# .env.data-keys, node_modules, dist) never enter the container. Unit tests are offline; no
# secret is needed. Dependencies persist in the named volume between runs.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

IMAGE=magi-linux-verify
VOLUME=magi-linux-work

if ! docker info >/dev/null 2>&1; then
	echo "[linux] no Docker engine is running: start one with 'colima start'." >&2
	exit 1
fi

docker build --quiet --tag "$IMAGE" scripts/linux >/dev/null

[ $# -gt 0 ] || set -- npm run verify

# Tracked files deleted in the working tree are listed by git but absent: leave them out.
git ls-files -z --cached --others --exclude-standard --deduplicate |
	while IFS= read -r -d '' f; do
		if [ -e "$f" ] || [ -L "$f" ]; then printf '%s\0' "$f"; fi
	done |
	{
		cat
		printf '.git\0'
	} |
	COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata --no-acls --null -T - -cf - |
	docker run --rm --interactive --init --volume "$VOLUME:/work" "$IMAGE" "$@"
