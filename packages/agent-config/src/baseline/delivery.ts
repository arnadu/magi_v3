/**
 * Delivery: how a change to MAGI's code reaches a running deployment. Not
 * something an actor asks MAGI to do, so it has no operations and its own
 * actors; it is written here until the Software Factory makes changes to the
 * code itself, when it moves to that mission's catalog. The checks each step
 * runs are listed, with why each exists, in `docs/software-factory.md`.
 */
import type { Approval } from "./render-parts.js";
import type { Actor, Entity, Journey } from "./types.js";

/** Approved separately from the rest of the platform's catalog. */
export const DELIVERY_STATUS: Approval = {
	status: "draft",
	since: "2026-12-13",
};

export const DELIVERY_ACTOR_IDS = ["MNT", "CI"] as const;
export type DeliveryActorId = (typeof DELIVERY_ACTOR_IDS)[number];

export const DELIVERY_ACTORS: readonly Actor<DeliveryActorId>[] = [
	{
		id: "MNT",
		name: "Maintainer: a person with push access to the repository and the Fly deploy token",
		authority:
			"Pushes to `main` (which deploys dev), dispatches the pipeline, promotes a commit to a named environment, sets up an environment",
		reachesThrough:
			"`git push` (through the pre-push hook), `gh workflow run`, the scripts `promote.sh`, `deploy-missions.sh` and `bootstrap.sh`",
	},
	{
		id: "CI",
		name: "The pipeline: GitHub Actions running the repository's workflows",
		authority:
			"Runs the gates on every pull request and every push to `main` or to a work branch (`work/<item-id>`); deploys dev only from `main`, after every gate passed; runs the nightly scan. Holds the deploy token, never the runtime secrets",
		reachesThrough:
			"`.github/workflows/`: `quality.yml` (gates, then the two deploy jobs), `deploy-control-plane.yml`, `build-execution-image.yml`, `security-nightly.yml`",
	},
];

type DeliveryEntity = Entity<string, string, DeliveryActorId>;

export const DELIVERY_ENTITIES: readonly DeliveryEntity[] = [
	{
		id: "deployment",
		name: "Deployment: one plane, at one commit, in one environment",
		store: {
			kind: "other",
			where:
				"Fly releases (the control plane) and the image the control plane pins in `FLY_MISSIONS_IMAGE` (the mission machines); a promotion's git tag `promote/<environment>/…`",
		},
		notes:
			"The two planes deploy separately: the control plane when a push touches what its image copies, the mission image when a push touches what that image copies. A running mission keeps the image it started with until it is suspended and resumed.",
		states: [
			{
				id: "building",
				meaning: "Its image is being built, scanned and started",
			},
			{
				id: "live",
				meaning:
					"Serving: the control plane passed its health check, or the mission image is the one new and resumed missions start from",
			},
			{
				id: "failed",
				meaning: "A step failed; the environment keeps the deployment it had",
			},
			{
				id: "superseded",
				meaning: "A later deployment of the same plane is live",
			},
		],
		transitions: [
			{
				from: null,
				event:
					"Every gate passed on a push to `main` that touched the plane's paths, or a dispatch",
				to: "building",
				actors: ["CI"],
			},
			{
				from: null,
				event: "Promotion of a commit to a named environment",
				to: "building",
				actors: ["MNT"],
				note: "From a clean tree only",
			},
			{
				from: "building",
				event:
					"The image starts and is deployed; for the mission image, the control plane is pinned to it",
				to: "live",
				actors: ["CI", "MNT"],
			},
			{
				from: "building",
				event: "A build, scan, start or health check fails",
				to: "failed",
				actors: ["CI", "MNT"],
			},
			{
				from: "live",
				event: "The next deployment of the plane is live",
				to: "superseded",
				actors: ["CI", "MNT"],
			},
		],
		invariants: [
			{
				id: "deployment.gates-first",
				text: "Nothing deploys dev unless every gate of the pipeline passed for that commit: a red gate stops both deploy jobs",
				enforcedBy: [{ kind: "test" }],
			},
			{
				id: "deployment.main-only",
				text: "Only `main` deploys dev or publishes, whatever started the run: a work branch, pushed or dispatched, runs the gates and nothing more",
				enforcedBy: [{ kind: "test" }],
			},
			{
				id: "deployment.actions-pinned",
				text: "Every action and container a workflow runs is pinned by digest, never by a tag that can move",
				enforcedBy: [{ kind: "test" }],
			},
			{
				id: "deployment.image-pinned",
				text: "Missions start from the exact image built for a commit, pinned on the control plane, never from a floating tag",
				enforcedBy: [{ kind: "review" }],
			},
			{
				id: "deployment.paths-complete",
				text: "Every file a plane's image copies is in that plane's path filter, so no change that alters an image goes undeployed",
				enforcedBy: [{ kind: "review" }],
				open: "A push whose gates failed leaves its changes undeployed until another push touches the same paths: redeploy on the next green push, or keep the dispatch as the remedy",
			},
			{
				id: "deployment.promotion-tagged",
				text: "A promoted environment's commit is tagged once both planes are live, so what runs there has an answer in git; a failed promotion leaves no tag",
				enforcedBy: [{ kind: "review" }],
			},
			{
				id: "deployment.no-runtime-secrets",
				text: "The pipeline holds only the deploy token; the runtime secrets are set on Fly and never pass through a workflow or an image layer",
				enforcedBy: [{ kind: "review" }],
			},
		],
	},
];

type DeliveryJourney = Journey<string, DeliveryActorId, never>;

export const DELIVERY_JOURNEYS: readonly DeliveryJourney[] = [
	{
		id: "D-01",
		title: "Ship a change to dev",
		actors: ["MNT", "CI"],
		operations: [],
		startsWhen: "The maintainer commits to `main`",
		steps: [
			{
				who: ["MNT"],
				does: "Commits: the pre-commit hook lints",
				operations: [],
			},
			{
				who: ["MNT"],
				does: "Pushes: the pre-push hook runs `npm run verify` and Semgrep on the changed files",
				operations: [],
				leaves: "The commit on `main`",
			},
			{
				who: ["CI"],
				does: "Runs every gate: build, lint, tests, scans, the Python suites, the trace",
				operations: [],
				leaves: "A run per commit; the trace published on its branch",
			},
			{
				who: ["CI"],
				does: "If the control plane's paths changed: builds its image, starts each process, deploys it",
				operations: [],
				leaves: "A `deployment` of the control plane",
			},
			{
				who: ["CI"],
				does: "If the mission image's paths changed: builds it, scans it, attacks it in the sandbox, pushes it and pins the control plane to it",
				operations: [],
				leaves: "A `deployment` of the mission image",
			},
			{
				who: ["MNT"],
				does: "Suspends and resumes a running mission that should take the new image",
				operations: [],
			},
		],
	},
	{
		id: "D-02",
		title: "Promote a commit to a named environment",
		actors: ["MNT"],
		operations: [],
		startsWhen:
			"The maintainer decides an environment such as beta should run a commit",
		steps: [
			{
				who: ["MNT"],
				does: "Runs `promote.sh` on a clean tree: the mission image, then the control plane",
				operations: [],
				leaves: "A `deployment` of each plane",
			},
			{
				who: ["MNT"],
				does: "Once both are live, the script tags the commit",
				operations: [],
				leaves: "The tag `promote/<environment>/…`",
			},
		],
	},
	{
		id: "D-03",
		title: "Scan the platform every night",
		actors: ["CI"],
		operations: [],
		startsWhen: "The nightly schedule, or a dispatch",
		note: "Nothing deployed is touched: the scan runs against a local copy.",
		steps: [
			{
				who: ["CI"],
				does: "Starts the control plane's image with a database and two test tenants on a network with no route out, and scans it",
				operations: [],
				leaves:
					"Counts in the log; findings in code scanning, seen by maintainers only",
			},
		],
	},
	{
		id: "D-04",
		title: "Set up an environment",
		actors: ["MNT"],
		operations: [],
		startsWhen: "A new environment is needed",
		steps: [
			{
				who: ["MNT"],
				does: "Runs `bootstrap.sh`: creates the apps, sets the runtime secrets on Fly, builds and deploys both planes",
				operations: [],
				leaves: "The environment, and a `deployment` of each plane",
			},
		],
	},
];
