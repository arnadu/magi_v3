/**
 * How AnalyzeMemories reads a query: agents pass a few keywords ("SEC-T6 budget objectives"), not
 * a phrase, so each word is matched on its own. A message matching all of them ranks first; when
 * too few do, messages matching most of them follow.
 */

/** Longer queries are cut here before they reach a regular expression, which scans every message. */
export const MAX_QUERY_CHARS = 200;
/** At most this many words of a query are searched for. */
export const MAX_QUERY_WORDS = 8;
const MIN_WORD_CHARS = 2;

/** The distinct words of a query, lower-cased, escaped for use in a regular expression. */
export function queryWords(query: string): string[] {
	const words = query
		.slice(0, MAX_QUERY_CHARS)
		.toLowerCase()
		.split(/\s+/)
		.map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
		.filter((w) => w.length >= MIN_WORD_CHARS);
	return [...new Set(words)].slice(0, MAX_QUERY_WORDS).map(escapeRegex);
}

export function escapeRegex(word: string): string {
	return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** How many of the (escaped) words the text contains, case-insensitively. */
export function matchedWords(text: string, words: readonly string[]): number {
	const lower = text.toLowerCase();
	return words.filter((w) => lower.includes(unescapeRegex(w))).length;
}

/** About 300 characters of the text around the first word it contains. */
export function excerptAround(text: string, words: readonly string[]): string {
	const lower = text.toLowerCase();
	const positions = words
		.map((w) => lower.indexOf(unescapeRegex(w)))
		.filter((i) => i >= 0);
	const idx = positions.length > 0 ? Math.min(...positions) : 0;
	const start = Math.max(0, idx - 100);
	const end = Math.min(text.length, idx + 200);
	return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

function unescapeRegex(word: string): string {
	return word.replace(/\\(.)/g, "$1");
}
