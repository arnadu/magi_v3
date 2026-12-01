#!/usr/bin/env bash
# The control-plane image starts: each of its two processes (the control plane, and the apps
# host that runs from the same image) is started with no configuration and must stop on its own
# "missing configuration" message, which it can only reach once every module it imports has
# loaded. A package the image lacks fails here, before the deploy, instead of on Fly at boot.
#
#   control-image-starts.sh <image>
set -euo pipefail
IMAGE="$1"

check() {
  local name="$1" expected="$2"
  shift 2
  local out
  out="$(timeout 60 docker run --rm --env-file /dev/null "$IMAGE" "$@" 2>&1 || true)"
  if grep -q "$expected" <<<"$out"; then
    echo "ok: $name loads every module and stops on: $expected"
    return 0
  fi
  echo "FAIL: $name did not reach its configuration check; its output:" >&2
  echo "$out" | tail -25 >&2
  return 1
}

check "control plane" "MONGODB_URI is required" node dist/index.js
check "apps host" "APPS_TICKET_KEY is not set" node dist/apps-host/main.js
