/** The pieces every rendered baseline document is made of, whatever its scope. */
import type {
	Actor,
	BaselineStatus,
	Enforcement,
	Entity,
	Instance,
	Invariant,
	Journey,
	Operation,
} from "./types.js";

/** Whether the product owner has approved a catalog's content, and since when. */
export interface Approval {
	status: BaselineStatus;
	since: string;
}

export const BASELINE_STATUS: Approval = {
	status: "approved",
	since: "2026-11-19",
};

function cell(text: string): string {
	return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export function table(head: string[], rows: string[][]): string {
	return [
		`| ${head.join(" | ")} |`,
		`|${head.map(() => "---").join("|")}|`,
		...rows.map((r) => `| ${r.map(cell).join(" | ")} |`),
	].join("\n");
}

export const code = (s: string) => `\`${s}\``;
const list = (xs: readonly string[]) => xs.join(", ");

/** The top of a generated page; `source` is where its entries are edited. */
export function header(
	title: string,
	intro: string,
	approval: Approval,
	source: string,
): string {
	const status =
		approval.status === "draft"
			? `**Draft since ${approval.since}, awaiting the product owner's approval.**`
			: `**Approved ${approval.since}.**`;
	return [
		`<!-- Generated from ${source} by \`npm run docs:baseline\`. Edit the catalog, not this file. -->`,
		"",
		`# ${title}`,
		"",
		`${status} ${intro}`,
		"",
	].join("\n");
}

function enforcement(e: Enforcement): string {
	switch (e.kind) {
		case "test":
			return "a test";
		case "scan":
			return `scan ${code(e.query)}`;
		case "runtime":
			return `runtime check in ${e.where}`;
		case "review":
			return "review";
	}
}

export function invariantLine(i: Invariant): string {
	const facts = [
		i.enforcedBy.length > 0
			? `enforced by ${i.enforcedBy.map(enforcement).join(", ")}`
			: "not yet enforced",
		...(i.decidedBy ? [`decided in ${i.decidedBy}`] : []),
		...(i.open ? [`**open decision:** ${i.open}`] : []),
	];
	return `- ${code(i.id)}: ${i.text} *(${facts.join("; ")})*`;
}

/** One entity: where it is kept, its states, its transitions and its invariants. */
export function entitySection(e: Entity): string[] {
	const store =
		e.store.kind === "collection"
			? `Stored as ${code(e.store.collection)} (${code(e.store.type)}${e.store.statusField ? `, field ${code(e.store.statusField)}` : ""}).`
			: `Stored in: ${e.store.where}.`;
	const parts = [`## ${e.name} (${code(e.id)})`, "", store];
	if (e.notes) parts.push("", e.notes);
	parts.push(
		"",
		table(
			["State", "Meaning"],
			e.states.map((s) => [
				code(s.id) +
					(s.planned ? " (planned)" : "") +
					(s.stored === null
						? " (not stored distinctly)"
						: s.stored
							? ` (stored as ${code(s.stored)})`
							: ""),
				s.meaning,
			]),
		),
		"",
	);
	if (e.transitions.length > 0) {
		parts.push(
			table(
				["From", "Event", "To", "Who", "Note"],
				e.transitions.map((t) => [
					t.from === null ? "—" : code(t.from),
					t.event,
					code(t.to),
					list(t.actors),
					t.note ?? "",
				]),
			),
			"",
		);
	}
	if (e.invariants.length > 0) {
		parts.push("Invariants:", ...e.invariants.map(invariantLine), "");
	}
	return parts;
}

const READ_RULE =
	"The same figure wherever it is shown; reading never changes it";

export function operationsTable(
	ops: readonly Omit<Operation, "group">[],
): string {
	return table(
		["Id", "Intent", "Actors", "Home", "Rules that hold for every actor"],
		ops.map((o) => [
			code(o.id) + (o.read ? " (read)" : "") + (o.planned ? " (planned)" : ""),
			o.intent + (o.startedBy ? `. Started by ${code(o.startedBy)}` : ""),
			list(o.actors),
			code(o.home),
			[...(o.read ? [READ_RULE] : []), ...o.rules].join("; "),
		]),
	);
}

export function journeysTable(journeys: readonly Journey[]): string {
	return table(
		["Id", "Journey", "Actors", "Operations", "Note"],
		journeys.map((j) => [
			j.id,
			j.title,
			list(j.actors),
			j.operations.map(code).join(", "),
			j.note ?? "",
		]),
	);
}

/** One particular object of an entity: its owner and what is particular to it. */
export function instanceSection(i: Instance): string[] {
	return [
		`### ${i.name} (${code(i.id)})${i.planned ? " (planned)" : ""}`,
		"",
		`A ${code(i.of)}, owned by ${list([i.owner])}.`,
		"",
		...Object.entries(i.settings).map(([k, v]) => `- **${k}:** ${v}`),
		"",
	];
}

/** A journey written as steps: what starts it, then each step with what it leaves behind. */
export function journeySection(j: Journey): string[] {
	return [
		`### ${j.id}: ${j.title}`,
		"",
		...(j.startsWhen ? [`**Starts when:** ${j.startsWhen}`, ""] : []),
		...(j.note ? [j.note, ""] : []),
		table(
			["#", "Who", "Does", "Operations", "Leaves"],
			(j.steps ?? []).map((s, i) => [
				String(i + 1),
				list(s.who),
				s.does + (s.planned ? " (planned)" : ""),
				s.operations.map(code).join(", "),
				s.leaves ?? "",
			]),
		),
		"",
	];
}

export function actorsTable(actors: readonly Actor[]): string {
	return table(
		["Id", "Actor", "Authority", "Reaches MAGI through"],
		actors.map((a) => [code(a.id), a.name, a.authority, a.reachesThrough]),
	);
}
