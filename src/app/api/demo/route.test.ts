import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The demo route while Discogs is busy: Next's cache is out of the picture
 * here (every request is a cache miss), and Discogs is played by the test.
 */

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("@/lib/discogs/client", async (original) => ({
  ...(await original<typeof import("@/lib/discogs/client")>()),
  getCollectionPage: vi.fn(),
}));

const discogs = await import("@/lib/discogs/client");
const { GET } = await import("./route");

const request = () => new Request("http://localhost:3000/api/demo", { headers: { "x-forwarded-for": "203.0.113.7" } });
const answer = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-27T10:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a busy demo", () => {
  it("asks Discogs again only after a wait that grows with each failure, whoever asks meanwhile", async () => {
    vi.mocked(discogs.getCollectionPage).mockRejectedValue(new discogs.DiscogsError("Discogs is busy right now.", 429, 16_000));
    expect(await answer(await GET(request()))).toEqual({ status: 502, body: { code: "discogs_down", retryAfterMs: 5000 } });
    expect(discogs.getCollectionPage).toHaveBeenCalledTimes(1);

    // A room full of visitors asking within the wait: answered at once with the time left, Discogs isn't asked.
    vi.advanceTimersByTime(2000);
    for (let i = 0; i < 10; i++) expect(await answer(await GET(request()))).toEqual({ status: 502, body: { code: "discogs_down", retryAfterMs: 3000 } });
    expect(discogs.getCollectionPage).toHaveBeenCalledTimes(1);

    // Once it's over, the next request tries again; failing again doubles the wait.
    vi.advanceTimersByTime(3000);
    expect((await answer(await GET(request()))).body).toMatchObject({ retryAfterMs: 10_000 });
    expect(discogs.getCollectionPage).toHaveBeenCalledTimes(2);

    // Discogs answers again: the demo is served, and the next failure waits five seconds again.
    vi.advanceTimersByTime(10_000);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue({ remaining: 50, data: { pagination: { page: 1, pages: 1, per_page: 100, items: 0 }, releases: [] } });
    const served = await answer(await GET(request()));
    expect(served.status).toBe(200);
    expect(served.body).toMatchObject({ records: [] });
    vi.mocked(discogs.getCollectionPage).mockRejectedValue(new discogs.DiscogsError("Discogs isn't responding.", 503));
    expect((await answer(await GET(request()))).body).toMatchObject({ retryAfterMs: 5000 });
  });
});
