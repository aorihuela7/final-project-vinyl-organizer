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

describe("the record card's tracklist from one visitor", () => {
  const sameVisitor = (id: number) =>
    tracklist.GET(new Request(`http://localhost:3000/api/discogs/release/${id}`, { headers: { "x-forwarded-for": "203.0.113.50" } }), {
      params: Promise.resolve({ id: String(id) }),
    });
  const release = () => ({ record: {} as never, tracklist: [], fetchedAt: new Date().toISOString() });

  it("counts a release fetched again because the cache dropped it as a miss, so going round such releases hits the strict limit", async () => {
    // Fetched a minute ago, so they look cached, but the cache dropped them to make room: every request fetches one again.
    for (let id = 1; id <= 40; id++) cache.releaseWarmth.mark(String(id), Date.now() - 60_000);
    vi.mocked(cache.getCachedRelease).mockImplementation(async (id) => {
      cache.releaseWarmth.mark(String(id));
      return release();
    });
    const statuses: number[] = [];
    for (let id = 1; id <= 40; id++) statuses.push((await sameVisitor(id)).status);
    // The anonymous strict limit (15 a minute), not the generous one for cached answers (300).
    expect(statuses.filter((s) => s === 200)).toHaveLength(15);
    expect(statuses.slice(15).every((s) => s === 429)).toBe(true);
  });

  it("still answers tracklists the cache holds", async () => {
    const visitor = (id: number) =>
      tracklist.GET(new Request(`http://localhost:3000/api/discogs/release/${id}`, { headers: { "x-forwarded-for": "203.0.113.51" } }), {
        params: Promise.resolve({ id: String(id) }),
      });
    for (let id = 101; id <= 150; id++) cache.releaseWarmth.mark(String(id), Date.now() - 60_000);
    vi.mocked(cache.getCachedRelease).mockImplementation(async () => release());
    for (let id = 101; id <= 150; id++) expect((await visitor(id)).status).toBe(200);
  });
});
