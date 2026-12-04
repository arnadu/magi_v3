import { useEffect, useState } from "react";
import { useMissionName } from "./app-hooks";
import {
	fetchMissionStatus,
	type MissionStatusValue,
	resumeMission,
	suspendMission,
} from "./data";
import { headerSpend } from "./mission-spend";
import {
	pendingStatus,
	statusAction,
	statusPollMs,
} from "./mission-status-action";
import { SignOutButton } from "./SignOutButton";
import type { FoldedTree } from "./types";

/** Suspend/Resume toggle for the mission dashboard header — same action the Missions list already has, without needing to go back there. A mission in error offers Resume. */
export function MissionStatusButton({ missionId }: { missionId: string }) {
	const [status, setStatus] = useState<MissionStatusValue | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		fetchMissionStatus(missionId).then(
			(s) => {
				if (!cancelled) setStatus(s);
			},
			() => {
				if (!cancelled) setStatus(null);
			},
		);
		return () => {
			cancelled = true;
		};
	}, [missionId]);

	// A resume can finish after its request gave up: re-read until it settles.
	useEffect(() => {
		if (status !== "provisioning" || busy) return;
		let cancelled = false;
		const timer = setInterval(
			() => {
				fetchMissionStatus(missionId).then(
					(s) => {
						if (!cancelled) setStatus(s);
					},
					() => {
						// A failed re-read keeps `provisioning`; the next tick tries again.
					},
				);
			},
			statusPollMs([status]),
		);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	}, [status, busy, missionId]);

	const action = statusAction(status);

	async function handleClick() {
		if (!action) return;
		setBusy(true);
		setError(null);
		const pending = pendingStatus(action);
		if (pending) setStatus(pending);
		try {
			await (action === "suspend" ? suspendMission : resumeMission)(missionId);
		} catch (e) {
			setError((e as Error).message);
		} finally {
			// The server's status, not a guess: a failed resume leaves `error`.
			setStatus(await fetchMissionStatus(missionId).catch(() => null));
			setBusy(false);
		}
	}

	if (!action && !busy) return null;

	return (
		<>
			<button
				type="button"
				className="header-status-btn"
				disabled={busy}
				onClick={handleClick}
			>
				{busy ? "…" : action === "suspend" ? "⏸ Suspend" : "▶ Resume"}
			</button>
			{error && <span className="error-msg header-status-error">{error}</span>}
		</>
	);
}

export function Header({
	subtitle,
	tree,
	budgetPaused,
	onBack,
	missionId,
}: {
	subtitle: string;
	tree?: FoldedTree;
	budgetPaused?: boolean;
	/** Shown as a "← Missions" link when set — only the per-mission view has anywhere to go back to. */
	onBack?: () => void;
	/** Shows a Suspend/Resume toggle when set — same lifecycle action the Missions list already has, available without leaving the mission dashboard. */
	missionId?: string;
}) {
	const spend = tree ? headerSpend(tree) : null;
	const missionName = useMissionName(missionId);
	return (
		<header>
			{onBack && (
				<button type="button" className="header-back-btn" onClick={onBack}>
					← Missions
				</button>
			)}
			<h1>
				<span className="dot" />{" "}
				{missionId
					? `Mission Cockpit — ${missionName ?? missionId}`
					: "MAGI Control Cockpit"}
			</h1>
			{missionId && <MissionStatusButton missionId={missionId} />}
			{spend && (
				<span
					className="mut"
					title="Every LLM and image call, as in the Limits panel"
				>
					spend <b>{`$${spend.spentUsd.toFixed(2)}`}</b>
					{spend.capUsd != null && ` / $${spend.capUsd.toFixed(2)} cap`}
				</span>
			)}
			{budgetPaused && (
				<span className="badge badge-bad" title="See the Limits tab">
					⏸ budget paused
				</span>
			)}
			<span className="grow" />
			<span className="mut" style={{ fontSize: 11 }}>
				{subtitle}
			</span>
			<SignOutButton />
		</header>
	);
}
