import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The two routes that read a release through the server cache ("Add a new
 * record" and the record card's tracklist) when Discogs refuses. Next hands an
 * error thrown inside a "use cache" function back to the route as a plain
 * Error that keeps only its digest (React Flight drops the class and its
 * fields): acrossCache plays that part, and Discogs is played by the test.
 */

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: null }) }));
vi.mock("@/lib/discogs/release-cache", async () => ({
  getCachedRelease: vi.fn(),
  releaseWarmth: (await import("@/lib/rate-limit")).cacheWarmth(3600_000),
}));

const { DiscogsError } = await import("@/lib/discogs/client");
const cache = await import("@/lib/discogs/release-cache");
const add = await import("./route");
const tracklist = await import("./[id]/route");

/** What reaches the route when `err` was thrown inside the cache: a plain Error with its digest, if it had one (Next makes one up otherwise). */
function acrossCache(err: Error): Error {
  const plain = new Error("An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details.");
  const digest = (err as { digest?: unknown }).digest;
  return Object.assign(plain, { digest: typeof digest === "string" ? digest : "2867531147" });
}

let visitor = 0;
/** Each request from its own address, so the per-visitor limits stay out of the way. */
const headers = () => ({ "x-forwarded-for": `198.51.100.${++visitor}` });
const askAdd = (id: number) => add.GET(new Request(`http://localhost:3000/api/discogs/release?id=${id}`, { headers: headers() }));
const askTracklist = (id: number) =>
  tracklist.GET(new Request(`http://localhost:3000/api/discogs/release/${id}`, { headers: headers() }), { params: Promise.resolve({ id: String(id) }) });
const answer = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });

beforeEach(() => {
  vi.mocked(cache.getCachedRelease).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([
  ["Add a new record", askAdd],
  ["the record card's tracklist", askTracklist],
])("%s, when Discogs refuses inside the server cache", (_name, ask) => {
  it("says a release gone from Discogs is gone", async () => {
    vi.mocked(cache.getCachedRelease).mockRejectedValue(acrossCache(new DiscogsError("Release not found.", 404)));
    expect(await answer(await ask(1001))).toEqual({ status: 404, body: { code: "release_not_found" } });
  });

  it("says Discogs is busy, with its wait, so the browser tries again by itself", async () => {
    vi.mocked(cache.getCachedRelease).mockRejectedValue(acrossCache(new DiscogsError("Discogs is busy right now.", 429, 16_000)));
    expect(await answer(await ask(1002))).toEqual({ status: 503, body: { code: "discogs_busy", retryAfterMs: 16_000 } });
  });

  it("says Discogs is down for anything else", async () => {
    vi.mocked(cache.getCachedRelease).mockRejectedValue(acrossCache(new DiscogsError("Discogs isn't responding.", 503, 2000)));
    expect(await answer(await ask(1003))).toEqual({ status: 502, body: { code: "discogs_down" } });
    vi.mocked(cache.getCachedRelease).mockRejectedValue(acrossCache(new Error("socket hang up")));
    expect(await answer(await ask(1004))).toEqual({ status: 502, body: { code: "discogs_down" } });
  });
});
