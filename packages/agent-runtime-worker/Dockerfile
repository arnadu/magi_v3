# Build stage — compile TypeScript from the repo root so workspace deps resolve.
# Base image pinned by digest (multi-arch index for node:22-slim) so a rebuild
# cannot silently pick up a different base; bump the digest deliberately, with
# the tag comment kept in step.
FROM node:22-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS builder

WORKDIR /app

# Copy workspace manifests first for layer caching.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/agent-config/package.json ./packages/agent-config/
COPY packages/agent-runtime-worker/package.json ./packages/agent-runtime-worker/
# control-plane is the only other npm workspace; copy its manifest so
# npm ci can satisfy the full workspace graph from the lock file.
COPY packages/control-plane/package.json ./packages/control-plane/

RUN npm ci --ignore-scripts

# --ignore-scripts above skips postinstall, so patch-package's own hook never
# runs; apply the pi-ai patch (patches/) explicitly.
COPY patches/ ./patches/
RUN npx patch-package

# Copy source.
COPY packages/agent-config/ ./packages/agent-config/
COPY packages/agent-runtime-worker/ ./packages/agent-runtime-worker/

# Build agent-config first (dependency of agent-runtime-worker).
RUN npm run build -w packages/agent-config
RUN npm run build -w packages/agent-runtime-worker

# Software Factory's code review cuts TypeScript into functions with the TypeScript parser, which the
# reference copy it reviews does not install: the extractor gets its own copy of the package,
# taken before the prune below removes it.
RUN mkdir -p /opt/magi/review-units/node_modules && \
    cp -r node_modules/typescript /opt/magi/review-units/node_modules/ && \
    cp packages/agent-runtime-worker/scripts/review-units.mjs /opt/magi/review-units/

# Only production dependencies reach the runtime image: the build and test tools (TypeScript,
# vitest, esbuild, vite) never run there, and carried most of the image scan's findings
# (2026-11-23: 30 of 45, all 3 critical). The extractor's copy above is a parser it runs, not
# a build tool.
RUN npm prune --omit=dev --ignore-scripts

# Runtime stage.
FROM node:22-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS runtime

# npm 11 in place of the base image's npm 10.9.x, whose bundled packages carried every
# remaining image-scan finding (2026-11-23: brace-expansion, picomatch, sigstore, pacote,
# ip-address; npm 11.21.2 has none). Agents and Software Factory's advisory triage run npm.
RUN npm install -g npm@11.21.2 && npm cache clean --force

# System dependencies.
# curl, zstd and ca-certificates: Software Factory's trace job installs the pinned CodeQL bundle
# (a .tar.zst, checksum verified) with the repository's scripts/trace/install-codeql.sh.
# `apt-get upgrade` keeps the base image's own packages patched at every build (2026-11-23: apt
# 2.6.1, CVE-2026-109518, fixed in 2.6.2).
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends \
    acl \
    sudo \
    git \
    python3 \
    python3-venv \
    curl \
    zstd \
    ca-certificates \
    nftables \
    && rm -rf /var/lib/apt/lists/*

# Install Chromium for BrowseWeb, image previews and serve-app's look-at-app
# (Playwright). Adds ~400 MB. The install runs the CLI of the very
# playwright-core the runtime ships (copied from the builder), so Chromium's
# revision is the one it looks for: a separately pinned `playwright@<version>`
# fell behind the lockfile (1.58.2 against 1.65.1, found 2026-12-23), and
# every tool that needs the browser silently went missing.
#
# Installed to a shared, world-readable path: the daemon runs as
# magi-operator, and a default install lands in /root/.cache (mode 700),
# where magi-operator's Playwright never looked — BrowseWeb could not
# launch on any mission machine until this was fixed (found 2026-10-18).
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright
COPY --from=builder /app/node_modules/playwright-core /tmp/playwright-core
RUN node /tmp/playwright-core/cli.js install chromium --with-deps && \
    chmod -R a+rX /opt/ms-playwright && rm -rf /tmp/playwright-core

# Managed Chromium policy: the browser may not open file://, chrome:// and
# other non-web schemes. Stagehand's agent can navigate to any URL the model
# picks, and a file:// page is read locally without passing the egress proxy
# (F-044). Root-owned and read-only to every agent; BrowseWeb refuses to start
# on Fly when this file is missing (browse-web.ts, chromiumPolicyProblem).
COPY packages/agent-runtime-worker/chromium-policy.json /etc/opt/chrome_for_testing/policies/managed/magi.json
RUN chmod 644 /etc/opt/chrome_for_testing/policies/managed/magi.json

# magi-shared group — every agent user of the mission belongs to it, and the
# shared folder is granted to it (ADR-0044). Agent users are created at daemon
# startup by ensureAgentUsers(); the image creates none but mission-copilot
# (tests/dockerfile-users.unit.test.ts holds it to that). The developer
# machine's pool users (magi-w1..magi-wN, setup-dev.sh) are not created here: a
# mission whose agent names one gets it at boot like any other agent user.
RUN groupadd -g 60100 magi-shared

# Non-root daemon user (uid 999). Owns the daemon process; never runs as root.
RUN useradd -m -u 999 -s /bin/bash magi-operator

# Mission-copilot OS user (ADR-0016; agent id "mission-copilot" maps to this
# username in production). Created at image build, not by the daemon at
# startup, so that /opt/magi-src below can be owned statically by root with
# this user's group — the daemon then never needs to (and cannot) change who
# may read the source the copilot trusts.
RUN useradd -m -u 60011 -s /bin/bash -G magi-shared mission-copilot

# Allow all users to access git repos under /missions and /app without "dubious
# ownership" errors. Agent users differ from magi-operator (uid 999), which owns
# the files the daemon writes to the Fly Volume.
RUN git config --system safe.directory /missions && \
    git config --system safe.directory /app

# magi-platform: runs platform tasks (mission.platform-task) through magi-task. Not in
# magi-shared, so the daemon's agent-wide sudo grants cannot reach it, and it holds no secret
# (sudo resets the environment). It owns /var/lib/magi/reference; the folder's group is
# magi-shared with the setgid bit, so everything a task writes there is readable by agents and
# writable by no agent. On the machine's own disk, not the mission volume: tasks rebuild their
# output at boot.
RUN useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin magi-platform && \
    mkdir -p /var/lib/magi/reference && \
    chown magi-platform:magi-shared /var/lib/magi/reference && \
    chmod 2750 /var/lib/magi/reference

# magi-create-user <name> <uid>: root helper invoked via sudo by magi-operator
# to create per-agent OS users at daemon startup, each with the uid the
# mission volume pins for it (daemon-boot/uid-map.ts): users are recreated on
# every boot, and a uid that changed would own another agent's files. The uid
# must be in 1001-59999, or 60001-60010 (the developer pool's uids, which older
# missions pinned when the image still created those users), and held by no
# other account. Validates the username format;
# idempotent for a user it (or this image) created. An existing name is only
# accepted if it is a real agent-class user — uid >= 1000 and a member of
# magi-shared — so an agent id that collides with a system account (root,
# magi-operator, daemon, …) fails here instead of silently becoming a sudo
# target that the group-scoped grant below would then refuse at dispatch time.
# Does NOT touch sudoers (CR-01) — no agent identity ever needs its own sudo
# grant; sudo is only ever invoked by the trusted daemon to spawn a subprocess
# AS an agent. Membership in magi-shared is what makes the new user a valid
# sudo target of magi-operator's group-scoped grant.
RUN printf '%s\n' \
      '#!/bin/bash' \
      'set -e' \
      'if [[ ! "$1" =~ ^[a-z][a-z0-9-]{0,31}$ ]]; then' \
      '  echo "magi-create-user: invalid username" >&2; exit 1' \
      'fi' \
      'if [[ ! "$2" =~ ^[1-9][0-9]{3,4}$ ]] || ! (( ($2 >= 1001 && $2 <= 59999) || ($2 >= 60001 && $2 <= 60010) )); then' \
      '  echo "magi-create-user: uid must be 1001-59999 or 60001-60010" >&2; exit 1' \
      'fi' \
      'if id "$1" >/dev/null 2>&1; then' \
      '  if [[ "$(id -u "$1")" != "$2" ]]; then' \
      '    echo "magi-create-user: $1 exists with another uid than $2" >&2; exit 1' \
      '  fi' \
      '  if [[ "$(id -u "$1")" -lt 1000 ]]; then' \
      '    echo "magi-create-user: $1 is a system account, not an agent user" >&2; exit 1' \
      '  fi' \
      '  if ! id -nG "$1" | tr " " "\n" | grep -qx magi-shared; then' \
      '    echo "magi-create-user: $1 exists but is not in magi-shared" >&2; exit 1' \
      '  fi' \
      '  exit 0' \
      'fi' \
      'if getent passwd "$2" >/dev/null; then' \
      '  echo "magi-create-user: uid $2 is held by another account" >&2; exit 1' \
      'fi' \
      'useradd -m -u "$2" -s /bin/bash -G magi-shared "$1"' \
      > /usr/local/bin/magi-create-user && chmod 755 /usr/local/bin/magi-create-user

# sudoers: ONLY magi-operator (the daemon) may invoke sudo, and only to become
# a member of magi-shared (every pool/per-agent user, never root or any other
# system identity) — CR-01's fix. Previously every pool/per-agent user held
# its own "ALL=(ALL)" grant (any target user, including root) directly, so an
# agent's own Bash tool could `sudo -u root magi-job /bin/bash` for a trivial
# container-root escalation; no agent identity has ever had a legitimate
# reason to invoke sudo itself (only the daemon does, to spawn each agent's
# isolated subprocess or create its OS user — daemon.ts/tools.ts). The
# `(%magi-shared)` group-based runas target means a newly created per-agent
# user is automatically a valid target the moment magi-create-user adds it to
# the group, with no sudoers file edit at runtime.
# env_keep for magi-job: sudo's default env_reset strips all custom vars before
# exec. A background job inherits exactly two: the Tool API address and its own
# scoped token. Data-provider keys are deliberately absent — jobs reach
# FRED/FMP/NewsAPI through the daemon's data-* tools (CR-04), never through a
# raw key in their environment, so sudo must not be able to pass one through
# even if the daemon's env ever leaked into a spawn.
RUN echo "Defaults!/usr/local/bin/magi-job env_keep += \"MAGI_TOOL_URL MAGI_TOOL_TOKEN WORKDIR\"" > /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(root) NOPASSWD: /usr/local/bin/magi-create-user" >> /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(%magi-shared) NOPASSWD: /usr/local/bin/magi-node" >> /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(%magi-shared) NOPASSWD: /usr/local/bin/magi-job" >> /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-net" >> /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(root) NOPASSWD: /usr/local/sbin/magi-admin" >> /etc/sudoers.d/magi && \
    echo "Defaults!/usr/local/bin/magi-app env_keep += \"PORT BASE_PATH JUPYTER_TOKEN GRADIO_SERVER_NAME GRADIO_SERVER_PORT GRADIO_ROOT_PATH GRADIO_ANALYTICS_ENABLED GRADIO_RUN_HISTORY JUPYTER_PATH JUPYTER_CONFIG_PATH JUPYTERLAB_DIR PYTHONSAFEPATH\"" >> /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(%magi-shared) NOPASSWD: /usr/local/bin/magi-app" >> /etc/sudoers.d/magi && \
    echo "magi-operator ALL=(magi-platform) NOPASSWD: /usr/local/sbin/magi-task" >> /etc/sudoers.d/magi && \
    chmod 440 /etc/sudoers.d/magi

# magi-net — the machine firewall (ADR-0037 decision 5, F-081): inbound only
# Fly SSH and the monitor port; on loopback, an app's port only for the daemon
# and the app's owner. Root-owned, run by the daemon through the sudo rule
# above; it validates its own arguments and reads no environment.
COPY packages/agent-runtime-worker/scripts/magi-net /usr/local/sbin/magi-net
RUN chown root:root /usr/local/sbin/magi-net && chmod 755 /usr/local/sbin/magi-net

# magi-admin — the team's access to the mission's shared folder (ADR-0044,
# F-088): gives the magi-shared group what earlier boots granted agent by agent,
# and closes request files to everyone but their author. Root-owned, run by the
# daemon through the sudo rule above; Python run isolated (-IS), standard
# library only; it validates its own arguments and reads no environment.
COPY packages/agent-runtime-worker/scripts/magi-admin /usr/local/sbin/magi-admin
RUN chown root:root /usr/local/sbin/magi-admin && chmod 755 /usr/local/sbin/magi-admin

# magi-task — platform tasks: the only code magi-platform runs (sudo rule above). Root-owned,
# checks its own arguments, sets its own environment.
COPY packages/agent-runtime-worker/scripts/magi-task /usr/local/sbin/magi-task
RUN chown root:root /usr/local/sbin/magi-task && chmod 755 /usr/local/sbin/magi-task

# magi-node wrapper — exec's the real Node binary at a stable path.
# Avoids the nvm PATH problem (nvm not in sudo PATH).
RUN printf '#!/bin/sh\nexec /usr/local/bin/node "$@"\n' > /usr/local/bin/magi-node && \
    chmod +x /usr/local/bin/magi-node

# magi-job wrapper — runs an arbitrary script as the agent's OS user.
RUN printf '#!/bin/sh\nexec "$@"\n' > /usr/local/bin/magi-job && \
    chmod +x /usr/local/bin/magi-job

# magi-app wrapper — runs an interactive app as its owner (ADR-0037). Its own
# sudo rule keeps exactly the app variables the daemon builds (app-commands.ts
# APP_ENV_KEEP), and nothing else; it also carries the owner-side kill.
RUN printf '#!/bin/sh\nexec "$@"\n' > /usr/local/bin/magi-app && \
    chmod +x /usr/local/bin/magi-app

# magi-tool CLI wrapper.
RUN printf '#!/bin/sh\nexec /usr/local/bin/node /app/packages/agent-runtime-worker/dist/cli-tool.js "$@"\n' \
    > /usr/local/bin/magi-tool && chmod +x /usr/local/bin/magi-tool

# Python venv for data factory scripts.
RUN python3 -m venv /opt/magi/venv && \
    chown -R root:magi-shared /opt/magi && \
    chmod -R g+rx /opt/magi

# The code-review extractor (review-units.mjs and its own typescript): root-owned, so agents run
# it and none can change it.
COPY --from=builder /opt/magi/review-units /opt/magi/review-units

# magi-python3 wrapper — the agent's own environment ($WORKDIR/.venv, layered
# on the platform's by the python-env skill) when it has one, else the platform
# venv. NOT a symlink (Python finds site-packages relative to argv[0]).
COPY packages/agent-runtime-worker/scripts/magi-python3 /usr/local/bin/magi-python3
RUN chmod 755 /usr/local/bin/magi-python3

WORKDIR /app

# Copy built app and config from builder.
COPY --from=builder /app/packages/ ./packages/
COPY --from=builder /app/node_modules/ ./node_modules/
COPY config/ ./config/
# packages/skills/ is not in the builder stage (not compiled TypeScript) — copy direct.
COPY packages/skills/ ./packages/skills/
# The runtime needs dist/ (and node_modules/) readable by every agent user:
# magi-tool and the isolated tool-executor run *as the agent*. The TypeScript
# source and the tests do not belong in the image at all — the only copy an
# agent may read is the copilot-gated one under /opt/magi-src below.
RUN rm -rf /app/packages/agent-config/src /app/packages/agent-config/tests \
           /app/packages/agent-runtime-worker/src /app/packages/agent-runtime-worker/tests

# /opt/magi-src/ — read-only platform source + spec for the mission copilot
# (ADR-0016) to diagnose platform bugs and check the real tool/skill catalog
# before granting one. Owned by root, group mission-copilot, mode 750: the
# copilot's own OS user (created above) can read it, every other agent's Bash
# gets EACCES (Bash has no software path check, A-002, so this mode is the
# whole boundary), and no runtime process — the daemon included — can modify
# or re-grant it, so what the copilot reads and trusts is fixed at build time.
# The daemon only verifies readability at startup (daemon-boot/agent-identity.ts).
# dist/ under /app is necessarily agent-readable (see above); the gate here is
# the human-readable source and the spec, which is what the copilot is told
# to consult.
RUN mkdir -p /opt/magi-src
COPY --from=builder --chown=root:mission-copilot /app/packages/agent-runtime-worker/src/ /opt/magi-src/packages/agent-runtime-worker/src/
COPY --from=builder --chown=root:mission-copilot /app/packages/agent-runtime-worker/prompts/ /opt/magi-src/packages/agent-runtime-worker/prompts/
COPY --from=builder --chown=root:mission-copilot /app/packages/agent-config/src/ /opt/magi-src/packages/agent-config/src/
COPY --chown=root:mission-copilot MAGI_V3_SPEC.md /opt/magi-src/MAGI_V3_SPEC.md
RUN chown root:mission-copilot /opt/magi-src && chmod -R 750 /opt/magi-src

# Install data factory Python dependencies into the shared venv.
RUN /opt/magi/venv/bin/pip install --no-cache-dir \
    -r /app/packages/skills/data-factory/requirements.txt

# Interactive apps (ADR-0037): JupyterLab with real-time collaboration, Gradio.
# About 550 MB installed (spike, 2026-11-21).
RUN /opt/magi/venv/bin/pip install --no-cache-dir \
    -r /app/packages/skills/serve-app/requirements.txt

# Security floor for what the venv brings with it (image scan, 2026-11-23): setuptools 66
# from Debian's ensurepip (CVE-2024-6345, CVE-2025-47273). soupsieve's fixed versions need
# Python >= 3.11.5 and bookworm ships 3.11.2: an exception in .trivyignore.yaml until the base
# moves to a newer Debian.
RUN /opt/magi/venv/bin/pip install --no-cache-dir --upgrade "setuptools>=78.1.1"

# Volume mount point for the Fly.io workspace volume.
RUN mkdir -p /missions && chown magi-operator:magi-shared /missions

EXPOSE 4000 4001

# Run daemon as non-root magi-operator user.
USER magi-operator

CMD ["node", "--import", "./packages/agent-runtime-worker/dist/node-polyfill.js", "packages/agent-runtime-worker/dist/daemon.js"]
