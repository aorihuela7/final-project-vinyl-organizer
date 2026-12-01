import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Add a new record"'s Discogs search, with Discogs played by the test. A record added from a search result (its
 * release couldn't be fetched) is stored with the time the route says, so it must be the server's.
 */

vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: "user_a" }) }));
vi.mock("@/lib/discogs/client", async (original) => ({
  ...(await original<typeof import("@/lib/discogs/client")>()),
  searchReleases: vi.fn(),
}));

const discogs = await import("@/lib/discogs/client");
const { GET } = await import("./route");

const T0 = new Date("2026-11-30T10:00:00.000Z").getTime();
let visitor = 0;
const ask = (q: string) => GET(new Request(`http://localhost:3000/api/discogs/search?q=${encodeURIComponent(q)}`, { headers: { "x-forwarded-for": `198.51.100.${++visitor}` } }));

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  vi.mocked(discogs.searchReleases).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a Discogs search", () => {
  it("says when it asked Discogs, by the server's clock, before the answer came", async () => {
    vi.mocked(discogs.searchReleases).mockImplementation(async () => {
      // Discogs takes two seconds to answer.
      vi.setSystemTime(T0 + 2000);
      return { remaining: 50, data: { results: [{ id: 7, type: "release", title: "Miles Davis - Kind Of Blue", format: ["Vinyl", "LP"] }] } } as never;
    });
    const res = await ask("kind of blue");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: Array<{ discogs_release_id: number }>; fetchedAt: string };
    expect(body.fetchedAt).toBe(new Date(T0).toISOString());
    expect(body.results.map((r) => r.discogs_release_id)).toEqual([7]);
  });
});
