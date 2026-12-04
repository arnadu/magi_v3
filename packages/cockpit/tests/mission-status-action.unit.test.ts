import { describe, expect, it } from "vitest";
import {
	pendingStatus,
	statusAction,
	statusPollMs,
} from "../src/mission-status-action";

describe("statusAction", () => {
	it("offers Resume for a suspended mission and for one in error", () => {
		expect(statusAction("running")).toBe("suspend");
		expect(statusAction("suspended")).toBe("resume");
		expect(statusAction("error")).toBe("resume");
	});

	it("offers nothing mid-transition, once destroyed, or when unknown", () => {
		for (const s of ["provisioning", "destroyed", "draft", null, undefined]) {
			expect(statusAction(s)).toBeNull();
		}
	});
});

describe("pendingStatus", () => {
	it("shows provisioning while a resume's request waits for the machine", () => {
		expect(pendingStatus("resume")).toBe("provisioning");
	});

	it("shows nothing in between for a suspend, which returns quickly", () => {
		expect(pendingStatus("suspend")).toBeNull();
	});
});

describe("statusPollMs", () => {
	it("re-reads quickly while a mission is provisioning, slowly otherwise", () => {
		expect(statusPollMs(["running", "provisioning"])).toBe(4_000);
		expect(statusPollMs(["running", "suspended", null])).toBe(30_000);
		expect(statusPollMs([])).toBe(30_000);
	});
});
