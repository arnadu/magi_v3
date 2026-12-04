import { describe, expect, it } from "vitest";
import {
	type ActionsInFlight,
	finishAction,
	rowState,
	settleActions,
	startAction,
} from "../src/mission-actions";

describe("mission actions in flight", () => {
	it("shows provisioning and disables the row while a resume runs", () => {
		const a = startAction({}, "m1", "resume");
		expect(rowState(a, "m1", "suspended")).toEqual({
			shownStatus: "provisioning",
			busy: true,
		});
	});

	it("keeps a suspend's row on the server's status, disabled", () => {
		const a = startAction({}, "m1", "suspend");
		expect(rowState(a, "m1", "running")).toEqual({
			shownStatus: "running",
			busy: true,
		});
	});

	it("keeps two missions' actions apart", () => {
		let a: ActionsInFlight = startAction({}, "A", "resume");
		a = startAction(a, "B", "resume");
		expect(rowState(a, "A", "suspended")).toEqual({
			shownStatus: "provisioning",
			busy: true,
		});
		a = finishAction(a, "B");
		a = settleActions(a);
		expect(rowState(a, "A", "suspended").busy).toBe(true);
		expect(rowState(a, "B", "running")).toEqual({
			shownStatus: "running",
			busy: false,
		});
	});

	it("stays disabled after the request ends until a refreshed list arrives", () => {
		const a = finishAction(startAction({}, "m1", "resume"), "m1");
		expect(rowState(a, "m1", "suspended")).toEqual({
			shownStatus: "provisioning",
			busy: true,
		});
		expect(rowState(settleActions(a), "m1", "running")).toEqual({
			shownStatus: "running",
			busy: false,
		});
	});

	it("keeps an action still in flight when a list arrives mid-request", () => {
		const a = startAction({}, "m1", "resume");
		expect(settleActions(a)).toBe(a);
		expect(finishAction(a, "other")).toBe(a);
	});
});
