import type { IncomingMessage, ServerResponse } from "node:http";
import type { AgentSwitch } from "../agent-switch.js";
import type { MonitorEventType } from "../monitor-server.js";
import type { RequestCtx, RouteEntry } from "./types.js";

export interface PauseResumeDeps {
	/** The switch in force: the stored config's `active` flags (agent-switch.ts). */
	agentSwitch: () => AgentSwitch;
	push: (type: MonitorEventType, payload: unknown) => void;
	statusPayload: () => Promise<unknown>;
	readAgentId: (
		req: IncomingMessage,
		res: ServerResponse,
	) => Promise<string | null>;
}

/**
 * POST /pause-agent, /resume-agent — the one home of agent.pause and agent.resume, for the
 * cockpit, the control copilot (through the proxy) and the mission copilot. A pause switches
 * the agent off (`active: false` in the mission's config), so it holds across any restart until
 * someone resumes it; the dispatcher reads the switch before each turn.
 */
export function createPauseResumeRoutes(deps: PauseResumeDeps): RouteEntry[] {
	const toggle =
		(active: boolean) =>
		async ({ req, res }: RequestCtx): Promise<void> => {
			const agentId = await deps.readAgentId(req, res);
			if (agentId === null) return;
			const sw = deps.agentSwitch();
			const verb = active ? "resume" : "pause";
			try {
				await sw.set(agentId, active, `operator (agent.${verb})`);
			} catch (e) {
				console.error(
					`[monitor] agent.${verb} failed to write the switch { agentId: "${agentId}", error: "${(e as Error).message}" } — the agent's state is unchanged`,
				);
				res.writeHead(500, { "Content-Type": "application/json" });
				res.end(
					JSON.stringify({
						ok: false,
						error: `could not ${verb} ${agentId}: ${(e as Error).message}`,
					}),
				);
				return;
			}
			console.log(`[monitor] Agent "${agentId}" ${verb}d`);
			deps.push(active ? "agent-resumed" : "agent-paused", { agentId });
			deps.push("status", await deps.statusPayload());
			res.writeHead(200, { "Content-Type": "application/json" });
			res.end(JSON.stringify({ ok: true, paused: [...(await sw.inactive())] }));
		};
	return [
		{
			method: "POST",
			path: "/pause-agent",
			operation: "agent.pause",
			handler: toggle(false),
		},
		{
			method: "POST",
			path: "/resume-agent",
			operation: "agent.resume",
			handler: toggle(true),
		},
	];
}
