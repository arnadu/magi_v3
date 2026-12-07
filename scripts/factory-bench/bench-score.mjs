/**
 * How bench-code.mjs scores an answer against a known bug (cases-code.json). A bug is found when
 * one defect both cites the bug's own lines and names it: the claim contains one of the case's
 * `mustSay` words. Citing the bug's function is not enough — on 2026-12-01 a scorer that took any
 * defect near the bug's lines counted 7 of 7, when reading the claims showed 1.
 */

/** Lines this close to a place count as citing it (a quote one line off is still the place). */
export const NEAR = 3;

const citesPlace = (evidence, places) =>
	(evidence ?? []).some((e) =>
		places.some(
			(p) =>
				e.file === p.file &&
				e.line >= p.lines[0] - NEAR &&
				e.line <= p.lines[1] + NEAR,
		),
	);

const says = (text, words) => {
	const t = String(text ?? "").toLowerCase();
	return words.some((w) => t.includes(w.toLowerCase()));
};

/**
 * Each defect of `answer` with whether it cites the bug's places (`at`), names it (`names`),
 * and both (`isTheBug`). A defect's own evidence is what counts: the answer's top-level list
 * gathers every defect's citations and would credit one defect with another's lines.
 */
export function scoreDefects(answer, found) {
	return (answer?.defects ?? []).map((d) => {
		const at = citesPlace(d.evidence, found.places);
		const names = says(`${d.claim ?? ""} ${d.scenario ?? ""}`, found.mustSay);
		return {
			kind: d.kind,
			claim: d.claim ?? "",
			at,
			names,
			isTheBug: at && names,
		};
	});
}

/** A lead (a stored positive) with a defect that is the bug. */
export function isFound(status, answer, found) {
	const lead = status === "finding" || status === "disputed";
	return lead && scoreDefects(answer, found).some((d) => d.isTheBug);
}
