import type { ServerResponse } from "node:http";
import type { AgentInfo } from "../monitor-server.js";
import type { RouteEntry } from "./types.js";

export interface DashboardShellDeps {
	/** Shared hub — also read directly/indirectly by several other clusters (budget, run-control, pause/resume) not yet migrated. */
	statusPayload: () => Promise<unknown>;
	clients: Set<ServerResponse>;
	agents: AgentInfo[];
}

/** `/events` (SSE stream), `/team`, `/status` — tightly coupled via `statusPayload`/the client registry. */
export function createDashboardShellRoutes(
	deps: DashboardShellDeps,
): RouteEntry[] {
	return [
		{
			method: "GET",
			path: "/events",
			operation: "agent.history",
			async handler({ req, res }) {
				// Read before the headers: a failure is then a 500, not a stream left open with no data.
				const status = JSON.stringify(await deps.statusPayload());
				res.writeHead(200, {
					"Content-Type": "text/event-stream",
					"Cache-Control": "no-cache",
					Connection: "keep-alive",
				});
				res.write("retry: 3000\n\n");
				res.write(`event: status\ndata: ${status}\n\n`);
				deps.clients.add(res);
				req.on("close", () => deps.clients.delete(res));
			},
		},
		{
			method: "GET",
			path: "/team",
			operation: "mission.status",
			handler({ res }) {
				res.writeHead(200, { "Content-Type": "application/json" });
				res.end(JSON.stringify(deps.agents));
			},
		},
		{
			method: "GET",
			path: "/status",
			operation: "mission.status",
			async handler({ res }) {
				const status = JSON.stringify(await deps.statusPayload());
				res.writeHead(200, { "Content-Type": "application/json" });
				res.end(status);
			},
		},
	];
}
