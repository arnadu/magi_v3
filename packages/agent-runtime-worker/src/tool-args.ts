/**
 * Validation of LLM-supplied tool arguments against the tool's own TypeBox
 * schema, before `execute` sees them (LP2).
 *
 * Every tool declares `parameters`, and that schema is what the model is
 * shown — but until this existed the arguments went straight from the
 * provider's JSON into `execute`, where each tool cast them. A missing or
 * mistyped field then surfaced as a `TypeError` deep inside the tool (an
 * unhandled 500 on the Tool API, a crashed turn in the loop) or, worse, as a
 * silently wrong action: the common root of the audit's EA1, MB1, DOC4, OB6
 * and MC7/MC8. A schema failure is now a normal tool error the model can read
 * and correct on its next call.
 *
 * The obvious coercions ("5" for a number, "true" for a boolean) are applied
 * before checking, so sloppy-but-unambiguous calls still run; the tool
 * receives the converted copy, never the model's original object. (`Value.Convert`
 * also wraps a single value where a list is expected: `"user"` → `["user"]`.)
 * One more is applied first, to a top-level parameter declared as a list or an
 * object: a string holding that value as JSON is decoded. Some models send
 * `'["user"]'` for `["user"]`, and keep doing it; `Value.Convert` alone would
 * make that a list of one string, `'["user"]'`.
 */

import { Value } from "@sinclair/typebox/value";
import type { MagiTool } from "./tools.js";

/** A rejection message must fit comfortably in the model's context; the received-arguments dump at its end can be megabytes (a WriteFile body). */
export const MAX_REJECTION_CHARS = 4_000;

export type ToolArgsCheck =
	| { ok: true; args: Record<string, unknown> }
	| { ok: false; message: string };

export function checkToolArguments(
	tool: Pick<MagiTool, "name" | "parameters">,
	call: {
		id: string;
		name: string;
		arguments: unknown;
		argumentsError?: string;
	},
): ToolArgsCheck {
	// The provider's text was not valid JSON: pi-ai then passes `{}`, on which a
	// tool whose parameters are all optional would run.
	if (call.argumentsError) {
		return {
			ok: false,
			message: boundedRejection(
				`Validation failed for tool "${call.name}": ${call.argumentsError}`,
			),
		};
	}
	// Checked here and not by pi-ai's validator, whose coercions go further
	// than "unambiguous": a null for a text field can become the text "null".
	const raw = (call.arguments ?? {}) as Record<string, unknown>;
	const converted = Value.Convert(
		tool.parameters,
		decodeStructuredStrings(tool.parameters, structuredClone(raw)),
	);
	const errors = [...Value.Errors(tool.parameters, converted)];
	if (errors.length === 0)
		return { ok: true, args: converted as Record<string, unknown> };
	const lines = errors.map(
		(e) =>
			`  - ${e.path.slice(1).replaceAll("/", ".") || "root"}: ${e.message}`,
	);
	return {
		ok: false,
		message: boundedRejection(
			`Validation failed for tool "${call.name}":\n${lines.join("\n")}\n\nReceived arguments:\n${JSON.stringify(raw, null, 2)}`,
		),
	};
}

interface PropertySchema {
	type?: unknown;
}

/** The JSON-in-a-string decoding above, on top-level parameters only. */
function decodeStructuredStrings(
	schema: unknown,
	args: Record<string, unknown>,
): Record<string, unknown> {
	const properties = (schema as { properties?: Record<string, PropertySchema> })
		.properties;
	if (!properties || typeof args !== "object" || args === null) return args;
	for (const [name, prop] of Object.entries(properties)) {
		const value = args[name];
		if (typeof value !== "string") continue;
		if (prop.type !== "array" && prop.type !== "object") continue;
		const decoded = parseJson(value);
		if (prop.type === "array" && Array.isArray(decoded)) {
			args[name] = decoded;
		} else if (
			prop.type === "object" &&
			decoded !== null &&
			typeof decoded === "object" &&
			!Array.isArray(decoded)
		) {
			args[name] = decoded;
		}
	}
	return args;
}

function parseJson(text: string): unknown {
	const t = text.trim();
	if (!t.startsWith("[") && !t.startsWith("{")) return undefined;
	try {
		return JSON.parse(t);
	} catch {
		return undefined;
	}
}

function boundedRejection(full: string): string {
	if (full.length <= MAX_REJECTION_CHARS) return full;
	// Keep the per-field errors (first lines) and drop the tail of the echoed
	// arguments; the model still has its own call in context.
	return `${full.slice(0, MAX_REJECTION_CHARS)}\n… [rejection message truncated at ${MAX_REJECTION_CHARS} chars]`;
}
