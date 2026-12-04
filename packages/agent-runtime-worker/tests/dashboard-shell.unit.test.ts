/** monitor-routes/dashboard-shell.ts: the status is read before any header is sent. */
import { describe, expect, it } from "vitest";
import { createDashboardShellRoutes } from "../src/monitor-routes/dashboard-shell.js";

function fakeRes() {
	const res = {
		headersSent: false,
		status: 0,
		body: "",
		writeHead(code: number) {
			res.status = code;
			res.headersSent = true;
			return res;
		},
		write(chunk: string) {
			res.body += chunk;
			return true;
		},
		end(chunk = "") {
			res.body += chunk;
			return res;
		},
	};
	return res;
}

const routes = (statusPayload: () => Promise<unknown>) =>
	createDashboardShellRoutes({ statusPayload, clients: new Set(), agents: [] });

describe("dashboard shell routes", () => {
	for (const path of ["/status", "/events"]) {
		it(`${path}: a status that cannot be read sends no header, so the server can answer 500`, async () => {
			const route = routes(async () => {
				throw new Error("down");
			}).find((r) => r.path === path);
			const res = fakeRes();
			await expect(
				// biome-ignore lint/suspicious/noExplicitAny: a minimal request/response pair
				route?.handler({ req: { on: () => {} }, res } as any),
			).rejects.toThrow("down");
			expect(res.headersSent).toBe(false);
		});
	}

	it("/events sends the status as its first event", async () => {
		const route = routes(async () => ({ ok: 1 })).find(
			(r) => r.path === "/events",
		);
		const res = fakeRes();
		// biome-ignore lint/suspicious/noExplicitAny: a minimal request/response pair
		await route?.handler({ req: { on: () => {} }, res } as any);
		expect(res.status).toBe(200);
		expect(res.body).toContain('event: status\ndata: {"ok":1}');
	});
});
