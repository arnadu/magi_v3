/**
 * The Fly.io Machines API transport: which app and token, and one bounded,
 * retrying request. The machine and volume operations are in fly-machines.ts.
 */

const FLY_API_BASE = "https://api.machines.dev/v1";

export function appName(): string {
	const name = process.env.FLY_MISSIONS_APP_NAME;
	if (!name) throw new Error("FLY_MISSIONS_APP_NAME is not set");
	return name;
}

export function apiToken(): string {
	const token = process.env.FLY_API_TOKEN_MACHINES;
	if (!token) throw new Error("FLY_API_TOKEN_MACHINES is not set");
	return token;
}

/** Every Fly call is bounded (FLY6): a hung call used to hang the Express handler or the scheduler tick that made it. */
export const FLY_TIMEOUT_MS = 30_000;
/** 429/5xx on an idempotent call (and 429 on any call — not processed) is retried this many times with backoff. */
export const FLY_RETRIES = 3;

export async function flyFetch(
	path: string,
	options: RequestInit = {},
	fetchFn: typeof fetch = fetch,
): Promise<Response> {
	const url = `${FLY_API_BASE}${path}`;
	const method = (options.method ?? "GET").toUpperCase();
	const idempotent = method === "GET" || method === "DELETE";
	let lastErr: unknown;
	for (let attempt = 1; attempt <= FLY_RETRIES; attempt++) {
		try {
			const res = await fetchFn(url, {
				...options,
				signal: options.signal ?? AbortSignal.timeout(FLY_TIMEOUT_MS),
				headers: {
					Authorization: `Bearer ${apiToken()}`,
					"Content-Type": "application/json",
					...options.headers,
				},
			});
			const retryable = res.status === 429 || (idempotent && res.status >= 500);
			if (!retryable || attempt === FLY_RETRIES) return res;
			lastErr = new Error(`Fly API ${res.status}`);
		} catch (e) {
			// Timeouts and connection errors: safe to retry only when the call
			// cannot have been applied twice.
			if (!idempotent || attempt === FLY_RETRIES) throw e;
			lastErr = e;
		}
		await new Promise((r) => setTimeout(r, 1_000 * attempt));
	}
	throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
