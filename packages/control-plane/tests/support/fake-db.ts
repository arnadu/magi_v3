/**
 * Minimal in-memory Mongo fake for control-plane unit tests. Supports only
 * what the resource modules use: dotted paths; equality (Dates and ObjectIds
 * by value); $exists, $in, $nin, $ne, $gt, $gte, $lt, $lte, $or; $set / $unset / $inc /
 * $setOnInsert / $addToSet / $push / $max; sessions whose transaction just runs its work;
 * find/sort/skip/limit, findOne, findOneAndUpdate and updateOne (with upsert), updateMany, insertOne,
 * deleteOne, distinct; a two-stage `aggregate([{$match}, {$group: {_id, field: {$sum: "$path"}}}])`
 * (exactly resource-monitor.ts's windowed spend query — not a general aggregation engine).
 * Array fields follow Mongo's element-matching rules for equality, $in/$nin/$ne and the
 * comparison operators. Not a general Mongo emulator.
 */

import type { Db } from "mongodb";
import { ObjectId } from "mongodb";

export type Doc = Record<string, unknown>;

/**
 * A dotted field path's keys. A key that reaches an object's prototype instead of a field
 * (`__proto__`, `constructor`, `prototype`) is refused, so no test can write into
 * Object.prototype by walking a path (prototype pollution).
 */
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function pathKeys(path: string): string[] {
	const keys = path.split(".");
	const bad = keys.find((k) => PROTOTYPE_KEYS.has(k));
	if (bad !== undefined) {
		throw new Error(
			`fake-db: field path ${JSON.stringify(path)} uses the reserved key ${bad}`,
		);
	}
	return keys;
}

/** The object's own property `key`, never one inherited from its prototype. */
function own(obj: unknown, key: string): unknown {
	return typeof obj === "object" && obj !== null && Object.hasOwn(obj, key)
		? (obj as Doc)[key]
		: undefined;
}

function getPath(doc: Doc, path: string): unknown {
	return pathKeys(path).reduce<unknown>((cur, key) => own(cur, key), doc);
}

/** The object at `keys` under `doc`, creating empty objects on the way. */
function parentFor(doc: Doc, keys: string[]): Doc {
	return keys.reduce<Doc>((cur, key) => {
		const next = own(cur, key);
		if (typeof next === "object" && next !== null) return next as Doc;
		const created: Doc = {};
		cur[key] = created;
		return created;
	}, doc);
}

function setPath(doc: Doc, path: string, value: unknown): void {
	const keys = pathKeys(path);
	parentFor(doc, keys.slice(0, -1))[keys[keys.length - 1]] = value;
}

function unsetPath(doc: Doc, path: string): void {
	const keys = pathKeys(path);
	const parent = keys
		.slice(0, -1)
		.reduce<unknown>((cur, key) => own(cur, key), doc);
	if (typeof parent === "object" && parent !== null) {
		delete (parent as Doc)[keys[keys.length - 1]];
	}
}

const isOperatorObject = (v: unknown): v is Doc =>
	typeof v === "object" &&
	v !== null &&
	!(v instanceof Date) &&
	!(v instanceof ObjectId) &&
	Object.keys(v).some((k) => k.startsWith("$"));

function comparable(v: unknown): unknown {
	if (v instanceof Date) return v.getTime();
	if (v instanceof ObjectId) return v.toHexString();
	return v;
}

function matchesValue(actual: unknown, cond: unknown): boolean {
	// Mongo array semantics: a scalar condition matches an array field when
	// any element matches; the negative operators require that no element does.
	if (Array.isArray(actual) && !Array.isArray(cond)) {
		if (!isOperatorObject(cond)) {
			return actual.some((el) => comparable(el) === comparable(cond));
		}
		const ops = Object.keys(cond as Doc);
		if (ops.every((op) => op === "$ne" || op === "$nin")) {
			return actual.every((el) => matchesValue(el, cond));
		}
		if (!ops.includes("$exists")) {
			return actual.some((el) => matchesValue(el, cond));
		}
	}
	if (!isOperatorObject(cond)) return comparable(actual) === comparable(cond);
	for (const [op, arg] of Object.entries(cond)) {
		const a = comparable(actual);
		const b = comparable(arg);
		switch (op) {
			case "$exists":
				if ((actual !== undefined) !== arg) return false;
				break;
			case "$in":
				if (!(arg as unknown[]).map(comparable).includes(a)) return false;
				break;
			case "$nin":
				if ((arg as unknown[]).map(comparable).includes(a)) return false;
				break;
			case "$ne":
				if (a === b) return false;
				break;
			case "$gt":
				if (!(actual !== undefined && (a as number) > (b as number)))
					return false;
				break;
			case "$gte":
				if (!(actual !== undefined && (a as number) >= (b as number)))
					return false;
				break;
			case "$lt":
				if (!(actual !== undefined && (a as number) < (b as number)))
					return false;
				break;
			case "$lte":
				if (!(actual !== undefined && (a as number) <= (b as number)))
					return false;
				break;
			default:
				throw new Error(`fake-db: unsupported operator ${op}`);
		}
	}
	return true;
}

function matches(doc: Doc, filter: Doc): boolean {
	for (const [key, cond] of Object.entries(filter)) {
		if (key === "$or") {
			if (!(cond as Doc[]).some((f) => matches(doc, f))) return false;
		} else if (!matchesValue(getPath(doc, key), cond)) {
			return false;
		}
	}
	return true;
}

function applyUpdate(doc: Doc, update: Doc, inserting = false): void {
	if (inserting) {
		for (const [path, value] of Object.entries(
			(update.$setOnInsert ?? {}) as Doc,
		)) {
			setPath(doc, path, value);
		}
	}
	for (const [path, value] of Object.entries((update.$set ?? {}) as Doc)) {
		setPath(doc, path, value);
	}
	for (const [path, by] of Object.entries((update.$inc ?? {}) as Doc)) {
		setPath(doc, path, ((getPath(doc, path) as number) ?? 0) + (by as number));
	}
	for (const path of Object.keys((update.$unset ?? {}) as Doc)) {
		unsetPath(doc, path);
	}
	for (const [path, value] of Object.entries((update.$addToSet ?? {}) as Doc)) {
		const list = (getPath(doc, path) as unknown[] | undefined) ?? [];
		if (!list.includes(value)) setPath(doc, path, [...list, value]);
	}
	for (const [path, value] of Object.entries((update.$push ?? {}) as Doc)) {
		const list = (getPath(doc, path) as unknown[] | undefined) ?? [];
		setPath(doc, path, [...list, value]);
	}
	for (const [path, value] of Object.entries((update.$max ?? {}) as Doc)) {
		const now = getPath(doc, path) as number | undefined;
		if (now === undefined || (value as number) > now) setPath(doc, path, value);
	}
}

const copy = (d: Doc): Doc => structuredClone(d);

/** The equality fields of an upsert's filter, as Mongo copies them into the new document. */
function upsertSeed(filter: Doc): Doc {
	const fresh: Doc = {};
	for (const [k, v] of Object.entries(filter)) {
		if (!k.startsWith("$") && !isOperatorObject(v)) setPath(fresh, k, v);
	}
	return fresh;
}

function collectionOver(docs: Doc[]) {
	return {
		async createIndex() {
			return "ok";
		},
		async insertOne(doc: Doc) {
			const stored = { ...doc };
			if (stored._id === undefined) stored._id = new ObjectId();
			docs.push(stored);
			return { acknowledged: true, insertedId: stored._id };
		},
		async findOne(filter: Doc) {
			const d = docs.find((x) => matches(x, filter));
			return d ? copy(d) : null;
		},
		async findOneAndUpdate(
			filter: Doc,
			update: Doc,
			opts: { returnDocument?: "before" | "after"; upsert?: boolean } = {},
		) {
			const d = docs.find((x) => matches(x, filter));
			if (!d) {
				if (!opts.upsert) return null;
				const fresh = upsertSeed(filter);
				applyUpdate(fresh, update, true);
				docs.push(fresh);
				return opts.returnDocument === "after" ? copy(fresh) : null;
			}
			const before = copy(d);
			applyUpdate(d, update);
			return opts.returnDocument === "before" ? before : copy(d);
		},
		async updateOne(filter: Doc, update: Doc, opts: { upsert?: boolean } = {}) {
			const d = docs.find((x) => matches(x, filter));
			if (d) {
				applyUpdate(d, update);
				return { matchedCount: 1, modifiedCount: 1 };
			}
			if (opts.upsert) {
				const fresh = upsertSeed(filter);
				applyUpdate(fresh, update, true);
				docs.push(fresh);
				return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
			}
			return { matchedCount: 0, modifiedCount: 0 };
		},
		async updateMany(filter: Doc, update: Doc) {
			let modifiedCount = 0;
			for (const d of docs) {
				if (matches(d, filter)) {
					applyUpdate(d, update);
					modifiedCount++;
				}
			}
			return { matchedCount: modifiedCount, modifiedCount };
		},
		async deleteOne(filter: Doc) {
			const i = docs.findIndex((x) => matches(x, filter));
			if (i >= 0) docs.splice(i, 1);
			return { deletedCount: i >= 0 ? 1 : 0 };
		},
		async distinct(field: string, filter: Doc = {}) {
			const values = new Set<unknown>();
			for (const d of docs) {
				if (matches(d, filter)) values.add(getPath(d, field));
			}
			return [...values].filter((v) => v !== undefined);
		},
		aggregate(pipeline: Doc[]) {
			let result = docs;
			for (const stage of pipeline) {
				if ("$match" in stage) {
					result = result.filter((d) => matches(d, stage.$match as Doc));
				} else if ("$group" in stage) {
					const group = stage.$group as Doc;
					const acc: Doc = { _id: group._id ?? null };
					for (const [key, spec] of Object.entries(group)) {
						if (key === "_id") continue;
						const sumField = isOperatorObject(spec)
							? (spec as Doc).$sum
							: undefined;
						if (typeof sumField !== "string" || !sumField.startsWith("$")) {
							throw new Error(
								`fake-db: unsupported $group accumulator for "${key}" (only "$sum: \\"$field\\"" is supported)`,
							);
						}
						const path = sumField.slice(1);
						acc[key] = result.reduce(
							(sum, d) => sum + ((getPath(d, path) as number) ?? 0),
							0,
						);
					}
					result = [acc];
				} else {
					throw new Error(
						`fake-db: unsupported aggregation stage "${Object.keys(stage)[0]}"`,
					);
				}
			}
			return { toArray: async () => result.map(copy) };
		},
		find(filter: Doc) {
			let result = docs.filter((d) => matches(d, filter));
			const cursor = {
				sort(spec: Record<string, 1 | -1>) {
					const [[key, dir]] = Object.entries(spec);
					result = [...result].sort(
						(a, b) =>
							((comparable(getPath(a, key)) as number) -
								(comparable(getPath(b, key)) as number)) *
							dir,
					);
					return cursor;
				},
				skip(n: number) {
					result = result.slice(n);
					return cursor;
				},
				limit(n: number) {
					result = result.slice(0, n);
					return cursor;
				},
				async toArray() {
					return result.map(copy);
				},
			};
			return cursor;
		},
	};
}

/** `initial` seeds named collections; the returned `data` arrays are live and mutated by the fake. */
export function fakeDb(initial: Record<string, Doc[]> = {}) {
	const data: Record<string, Doc[]> = {};
	for (const [name, docs] of Object.entries(initial)) data[name] = docs;
	// A transaction runs its work once against the same arrays: the fake has
	// no concurrency, so atomicity is not exercised here (integration tests do).
	const client = {
		startSession: () => ({
			withTransaction: async <T>(work: (s: unknown) => Promise<T>) => work({}),
			endSession: async () => {},
		}),
	};
	const db = {
		client,
		collection(name: string) {
			data[name] ??= [];
			return collectionOver(data[name]);
		},
	} as unknown as Db;
	return { db, data };
}
