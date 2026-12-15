<!-- Generated from packages/agent-config/src/baseline/delivery.ts by `npm run docs:baseline`. Edit the catalog, not this file. -->

# Delivery

**Draft since 2026-12-13, awaiting the product owner's approval.** How a change to MAGI's code reaches a running deployment: who takes part, what a deployment goes through, what must always hold, and the journeys from a commit to a live environment. It is not something an actor asks MAGI to do, so it has no operations and its own actors. It belongs to the platform until the Software Factory makes changes to the code itself, and then moves to that mission's catalog. Each check the pipeline runs, with why it exists, is in the [automation register](../software-factory.md).

## Who takes part

| Id | Actor | Authority | Reaches MAGI through |
|---|---|---|---|
| `MNT` | Maintainer: a person with push access to the repository and the Fly deploy token | Pushes to `main` (which deploys dev), dispatches the pipeline, promotes a commit to a named environment, sets up an environment | `git push` (through the pre-push hook), `gh workflow run`, the scripts `promote.sh`, `deploy-missions.sh` and `bootstrap.sh` |
| `CI` | The pipeline: GitHub Actions running the repository's workflows | Runs the gates on every pull request and every push to `main` or to a work branch (`work/<item-id>`); deploys dev only from `main`, after every gate passed; runs the nightly scan. Holds the deploy token, never the runtime secrets | `.github/workflows/`: `quality.yml` (gates, then the two deploy jobs), `deploy-control-plane.yml`, `build-execution-image.yml`, `security-nightly.yml` |

## Deployment: one plane, at one commit, in one environment (`deployment`)

Stored in: Fly releases (the control plane) and the image the control plane pins in `FLY_MISSIONS_IMAGE` (the mission machines); a promotion's git tag `promote/<environment>/…`.

The two planes deploy separately: the control plane when a push touches what its image copies, the mission image when a push touches what that image copies. A running mission keeps the image it started with until it is suspended and resumed.

| State | Meaning |
|---|---|
| `building` | Its image is being built, scanned and started |
| `live` | Serving: the control plane passed its health check, or the mission image is the one new and resumed missions start from |
| `failed` | A step failed; the environment keeps the deployment it had |
| `superseded` | A later deployment of the same plane is live |

| From | Event | To | Who | Note |
|---|---|---|---|---|
| — | Every gate passed on a push to `main` that touched the plane's paths, or a dispatch | `building` | CI |  |
| — | Promotion of a commit to a named environment | `building` | MNT | From a clean tree only |
| `building` | The image starts and is deployed; for the mission image, the control plane is pinned to it | `live` | CI, MNT |  |
| `building` | A build, scan, start or health check fails | `failed` | CI, MNT |  |
| `live` | The next deployment of the plane is live | `superseded` | CI, MNT |  |

Invariants:
- `deployment.gates-first`: Nothing deploys dev unless every gate of the pipeline passed for that commit: a red gate stops both deploy jobs *(enforced by a test)*
- `deployment.main-only`: Only `main` deploys dev or publishes, whatever started the run: a work branch, pushed or dispatched, runs the gates and nothing more *(enforced by a test)*
- `deployment.actions-pinned`: Every action and container a workflow runs is pinned by digest, never by a tag that can move *(enforced by a test)*
- `deployment.image-pinned`: Missions start from the exact image built for a commit, pinned on the control plane, never from a floating tag *(enforced by review)*
- `deployment.paths-complete`: Every file a plane's image copies is in that plane's path filter, so no change that alters an image goes undeployed *(enforced by review; **open decision:** A push whose gates failed leaves its changes undeployed until another push touches the same paths: redeploy on the next green push, or keep the dispatch as the remedy)*
- `deployment.promotion-tagged`: A promoted environment's commit is tagged once both planes are live, so what runs there has an answer in git; a failed promotion leaves no tag *(enforced by review)*
- `deployment.no-runtime-secrets`: The pipeline holds only the deploy token; the runtime secrets are set on Fly and never pass through a workflow or an image layer *(enforced by review)*

## Journeys

### D-01: Ship a change to dev

**Starts when:** The maintainer commits to `main`

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | MNT | Commits: the pre-commit hook lints |  |  |
| 2 | MNT | Pushes: the pre-push hook runs `npm run verify` and Semgrep on the changed files |  | The commit on `main` |
| 3 | CI | Runs every gate: build, lint, tests, scans, the Python suites, the trace |  | A run per commit; the trace published on its branch |
| 4 | CI | If the control plane's paths changed: builds its image, starts each process, deploys it |  | A `deployment` of the control plane |
| 5 | CI | If the mission image's paths changed: builds it, scans it, attacks it in the sandbox, pushes it and pins the control plane to it |  | A `deployment` of the mission image |
| 6 | MNT | Suspends and resumes a running mission that should take the new image |  |  |

### D-02: Promote a commit to a named environment

**Starts when:** The maintainer decides an environment such as beta should run a commit

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | MNT | Runs `promote.sh` on a clean tree: the mission image, then the control plane |  | A `deployment` of each plane |
| 2 | MNT | Once both are live, the script tags the commit |  | The tag `promote/<environment>/…` |

### D-03: Scan the platform every night

**Starts when:** The nightly schedule, or a dispatch

Nothing deployed is touched: the scan runs against a local copy.

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | CI | Starts the control plane's image with a database and two test tenants on a network with no route out, and scans it |  | Counts in the log; findings in code scanning, seen by maintainers only |

### D-04: Set up an environment

**Starts when:** A new environment is needed

| # | Who | Does | Operations | Leaves |
|---|---|---|---|---|
| 1 | MNT | Runs `bootstrap.sh`: creates the apps, sets the runtime secrets on Fly, builds and deploys both planes |  | The environment, and a `deployment` of each plane |
