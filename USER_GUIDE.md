# MAGI V3 — Usage Guide

## Prerequisites

Copy `secrets.env.template` to `.env` and fill in the required values. At minimum you need `ANTHROPIC_API_KEY`, `MONGODB_URI`, and `CONTROL_API_KEY`. For the control plane UI (Google Sign-In), also fill in the four Firebase vars — see [docs/deployment.md §5](docs/deployment.md#5-firebase-authentication-setup) for where to get them.

Run the dev setup script **as root** to create pool users and configure passwordless sudo for agent isolation:

```bash
sudo bash scripts/setup-dev.sh
```

This creates pool users `magi-w1..w6`, the `magi-copilot` user (control-plane copilot), and the `mission-copilot` user (per-mission copilot, ADR-0016), sets up `/missions/` with shared ACLs, creates `/home/magi-copilot/workdir` with the correct group permissions, and writes `/etc/sudoers.d/magi` so the orchestrator can fork tool processes as pool users without a password prompt. It is idempotent — safe to re-run at any time.

> **nvm users:** the sudoers rule pins the exact `node` binary path. If you upgrade Node via nvm, re-run the script to update the entry, otherwise tool execution will fail.

Build all packages:

```bash
npm run build
```

### BrowseWeb tool (optional)

Enables JS-rendered page browsing and interactive browser automation. Without this, the `BrowseWeb` tool is silently absent from the agent's toolbox; all other tools work normally.

**Step 1 — install the Chromium binary** (~200 MB, pinned version):

```bash
cd packages/agent-runtime-worker
npx playwright install chromium
```

**Step 2 — install OS-level system dependencies** (required on Linux/WSL/servers; may already be present on desktop systems):

```bash
cd packages/agent-runtime-worker
npx playwright install-deps chromium
```

This installs packages like `libnspr4`, `libnss3`, `libatk1.0-0`, and other shared libraries that Chromium headless shell requires. Requires `sudo` (the command prompts automatically). Without this step, Chromium crashes on launch with a missing `.so` error.

Run both commands once after cloning; re-run after Playwright version upgrades.

> **Production / Docker note:** In a Dockerfile, run both commands during the image build. The `install-deps` step is equivalent to the official `playwright install-deps` or adding the packages listed in the Playwright docs for your distro. Use `--with-deps` shorthand: `npx playwright install --with-deps chromium`.


### CreateImage tool (optional)

Lets agents have images made: logos and icons (SVG), illustrations, diagrams, and edits of an
image (ADR-0035). It needs `OPENROUTER_API_KEY` (the image models are served through
OpenRouter); without it the tool is absent. Chromium (above) is used to render previews for
critique and the contact sheet; without it, raster images are still critiqued from the files,
but SVG candidates are not.

- **Asking for images:** tell the agent what you need (purpose, subject, style, colours, exact
  text). It calls `CreateImage` with a brief, following the `illustration` skill.
- **Results:** `shared/images/<job-id>/` holds the candidates, `manifest.json` (model, prompt,
  cost and notes per candidate) and `contact-sheet.html`, which opens in the cockpit's Files
  panel. Ask the agent to refine a candidate by its number.
- **Cost:** each call is capped (default 8 images and $1.50, at most 16 and $5) and counts
  against the mission's spend cap like any LLM call; an image with no reported charge is
  recorded at the model's ceiling price, never as free.
- **Settings:** Mission Config → *Image generation*: the model that writes prompts and
  critiques (default Claude Sonnet) and which kinds of image are allowed, with each model's
  ceiling price. Turn the tool off for an agent with `disabledTools: [CreateImage]`.

---

## Local execution mode (full stack without Fly.io)

`LOCAL_EXECUTION=true` makes the control plane write mission config to disk instead of provisioning a Fly machine. You start the daemon manually; the control plane proxy routes dashboard traffic to `127.0.0.1:4000`.

**Terminal 1 — control plane:**
```bash
LOCAL_EXECUTION=true FLY_API_TOKEN_MACHINES=dummy FLY_MISSIONS_APP_NAME=dummy \
node packages/control-plane/dist/index.js
```

The control plane loads `.env` automatically via dotenv — the Firebase vars you set there are picked up at startup. No need to inline them in the command.

**Authenticate.** Open **http://localhost:3000** in your browser and click **Sign in with Google**. A Firebase OAuth popup opens; sign in with any Google account. Each account sees only its own missions. To skip Google auth (e.g. in scripts or CI), use `CONTROL_API_KEY` as a bearer token — it grants full admin visibility.

**Launch a session from the UI.** The terminal prints the daemon start command, e.g.:
```
[local-provision] Mission files written to: /home/you/.magi/local/my-mission-001/
[local-provision] Start the daemon in a separate terminal:
  MISSION_ID=my-mission-001 \
  npm run daemon -w packages/agent-runtime-worker
```

**Terminal 2 — daemon:**
```bash
MISSION_ID=my-mission-001 \
npm run daemon -w packages/agent-runtime-worker
```

The daemon reads its structured config (`mission`/`agents`/`missionCopilotLimits`) directly from
the mission's own MongoDB document via `MISSION_ID` — no YAML file involved for a
control-plane-launched mission (ADR-0021). Team files (skills, playbooks) come from the same
document: the daemon writes them to its own `team/` folder at every boot. The control plane also
writes a copy under `~/.magi/local/<missionId>/team/` (base directory: `LOCAL_MISSIONS_DIR`), but
the daemon does not read it, so change team files through the mission's config, not on disk. The
cockpit, copilot, and all lifecycle controls (suspend/resume/destroy) work normally.

---

## Single-run CLI

Runs a task to completion and exits. All agent activity is logged to stdout.

```bash
cd packages/agent-runtime-worker
TEAM_CONFIG=../../config/teams/test/word-count.yaml npm run cli -- "count the words in greeting.txt"
```

Pause after each agent turn to inspect state:

```bash
TEAM_CONFIG=../../config/teams/test/word-count.yaml npm run cli -- "count the words in greeting.txt" --step
```

---

## Watching messages in a second terminal

`cli:tail` connects directly to MongoDB and prints messages as they are inserted — no daemon required.

**User-facing messages only (what the team reports back to you):**

```bash
cd packages/agent-runtime-worker
TEAM_CONFIG=../../config/teams/test/word-count.yaml npm run cli:tail
```

**All inter-agent traffic (Lead ↔ Worker, tool calls, etc.):**

```bash
TEAM_CONFIG=../../config/teams/test/word-count.yaml npm run cli:tail -- --all
```

Press `Ctrl+C` to stop tailing.

---

## Persistent daemon

Starts the team and keeps it running indefinitely. Sleeps on a MongoDB Change Stream when the inbox is empty; wakes automatically when a new message arrives.

### Starting the daemon

The daemon is a blocking foreground process — it holds the terminal while it runs and prints all agent activity to stdout. The recommended workflow is to start it in a dedicated terminal (or tmux pane) and use separate terminals for `cli:post`, `cli:tail`, and `cli:stop`.

```bash
# Terminal 1 — daemon (stays open, logs here)
cd packages/agent-runtime-worker
TEAM_CONFIG=../../config/teams/equity-research.yaml npm run daemon
```

If you want to run it in the background and return to the same terminal:

```bash
TEAM_CONFIG=../../config/teams/equity-research.yaml npm run daemon &
# Bring it back to foreground: fg
# Or just use a second terminal — that's cleaner
```

### Sending messages

```bash
# Terminal 2 — operator commands
TEAM_CONFIG=../../config/teams/equity-research.yaml npm run cli:post -- "your message"

# Send to a specific agent instead of the default lead:
TEAM_CONFIG=../../config/teams/equity-research.yaml npm run cli:post -- --to economist "re-run macro research"
```

### Watching replies

```bash
TEAM_CONFIG=../../config/teams/equity-research.yaml npm run cli:tail          # user-facing messages only
TEAM_CONFIG=../../config/teams/equity-research.yaml npm run cli:tail -- --all # all inter-agent traffic
```

### Stopping the daemon

**Preferred — graceful shutdown via PID file:**

```bash
# From any terminal (daemon keeps running in Terminal 1):
MISSION_ID=<mission id> npm run cli:stop -w packages/agent-runtime-worker
```

This sends SIGTERM to the daemon process. It aborts any in-progress agent turn (the turn is recorded as aborted; its unread mail is not replayed), closes the MongoDB connection and removes the PID file; if shutdown takes longer than 30 s the daemon exits anyway.

**`POST /stop`** on the monitor server (`curl -X POST http://localhost:4000/stop`, no token needed for a local daemon) asks for the same graceful shutdown. There is no Kill button any more: the pre-cockpit dashboard was deleted (F-052).

**Ctrl+C** works if the daemon is in the foreground (Terminal 1) and not mid-turn. If it appears to hang, Ctrl+C a second time will force-exit.

**Last resort — if the port is still held after the above:**

```bash
lsof -ti tcp:4000 | xargs kill -9
```

This hard-kills every process holding port 4000. Only needed if the daemon was killed with Ctrl+Z (suspend, not terminate) or `kill -9` without letting it clean up.

> **Note:** the daemon now refuses to start if another instance is already running for the same mission. If you see `Already running as PID N`, either stop the existing daemon first (`npm run cli:stop`) or check whether it is truly dead (`kill -0 N`; if you get "No such process" the PID file is stale and will be cleaned up automatically on the next start).

---

## Monitoring a running daemon

The daemon's monitor server on **http://localhost:4000** serves JSON, SSE and file routes only —
there is no HTML dashboard on the execution plane any more (the pre-cockpit dashboard was deleted
in Sprint 28f, F-052). The cockpit, served by the control plane, is the only UI; in local
development without a control plane, use the CLI and the monitor routes directly:

```bash
TEAM_CONFIG=$PWD/config/teams/<team>.yaml npm run cli:tail -w packages/agent-runtime-worker   # follow the mailbox
TEAM_CONFIG=$PWD/config/teams/<team>.yaml npm run cli:post -w packages/agent-runtime-worker -- --to lead "message"
curl -s localhost:4000/status | jq .                                   # agents, cost, context usage
curl -s localhost:4000/team | jq .
curl -sN localhost:4000/events                                         # live SSE stream
curl -s "localhost:4000/files/shared?path=" | jq .                     # browse the shared folder
```

Every route also answers through the control plane's proxy at `/missions/<id>/…` with the
operator's session, which is how the cockpit reaches it. On Fly machines each route requires the
per-mission `x-monitor-token`, which the proxy injects.

---

## Available team configs

| Config | Agents | Purpose |
|--------|--------|---------|
| `config/teams/test/word-count.yaml` | lead, worker | Dev smoke-test: count words in a file |
| `config/teams/test/fetch-share.yaml` | lead, analyst | Fetch a PDF and inspect page images |
| `config/teams/test/skills-test.yaml` | lead, worker | Skill creation and git-provenance workflow |
| `config/teams/test/hello-world.yaml` | echo | Minimal single-agent hello-world |
| `config/teams/test/reflection-test.yaml` | researcher | Context-management / reflection smoke-test |
| `config/teams/test/daemon-job-test.yaml` | data-researcher | Daemon background-job integration test |
| `config/teams/test/data-factory-test.yaml` | data-researcher | Data-factory integration test |

---

## Tests

```bash
npm test                   # unit tests — no LLM, no network
npm run test:integration   # integration tests — requires ANTHROPIC_API_KEY + MONGODB_URI
npm run lint               # Biome lint check
npm run lint:fix           # Biome auto-fix
npm run verify             # what the pre-push hook and CI run (build, lint, tripwires, structure, typecheck, coverage)
npm run trace              # compare the code with the catalog; reports in analysis/

# The skills' Python tests (review pipeline, data factory), also run by CI:
(cd tests/review_pipeline && python3 -m pytest -q)
```

### On macOS

The daemon's isolation rests on Linux (`getfacl`/`setfacl`, pool users from `setup-dev.sh`), so
about 30 unit tests cannot pass on a Mac, and a mission daemon cannot run there with its
isolation. Run the checks in a Linux container instead, with a Docker engine such as Colima
(`brew install colima docker docker-buildx`, then `colima start`):

```bash
bash scripts/linux/verify.sh                        # npm run verify, on Linux
bash scripts/linux/verify.sh npm test -- <file>     # any other command
```

The pre-push hook does this by itself on macOS. Only the files git sees are sent into the
container (never `secrets.env`, `.env` or `.env.data-keys`); dependencies and build output are
kept in the `magi-linux-work` volume between runs (`docker volume rm magi-linux-work` to start
clean).

Run a single integration test file:

```bash
npx vitest run --config vitest.integration.config.ts \
  packages/agent-runtime-worker/tests/multi-agent.integration.test.ts
```

---

## Troubleshooting

**`sudo: a password is required` / `401 Unauthorized` from magi-job / sudo prompts in daemon terminal**

`setup-dev.sh` has not been run, or Node was upgraded since it last ran. Re-run:
```bash
sudo env NODE_BIN=$(which node) scripts/setup-dev.sh
```
The script is idempotent. Re-run it whenever you upgrade Node or switch nvm versions.

**`EACCES: permission denied, mkdir '/home/magi-copilot/workdir/skills/_platform'`**

Your user is not in the `magi-shared` group. `setup-dev.sh` now adds `$SUDO_USER` automatically, so re-running it fixes this. Then open a new terminal for the group change to take effect. Or manually:
```bash
sudo usermod -aG magi-shared $USER
# open a new terminal, then restart the control plane
```

**Port 4000 already in use**
```bash
lsof -ti tcp:4000 | xargs kill -9
```

**`magi-python3` fails / PEP 668 error**

`magi-python3` must be a wrapper script, not a symlink — Debian 12+ forbids pip into system Python. Re-run `setup-dev.sh` to recreate `/opt/magi/venv` and the wrapper at `/usr/local/bin/magi-python3`.

**"Fly API returned 401" when launching a mission**

The control plane was started with `FLY_API_TOKEN_MACHINES=dummy`. Use local execution mode instead (see below), or start without the dummy overrides to use real Fly credentials.

**Templates not appearing in the UI after a database reset**

The control plane reads templates from `config/teams/*.yaml` into memory at startup; they are never stored in the database (ADR-0021), so dropping the database does not affect them. If templates are missing, check the control plane's startup log for `[templates]` lines (a template that fails validation is skipped) and `TEMPLATE_ALLOWLIST`. Test configs under `config/teams/test/` are excluded from the UI by design.
