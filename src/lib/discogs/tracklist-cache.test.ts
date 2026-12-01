import { afterEach, describe, expect, it } from "vitest";
import { TRACKLIST_MAX_AGE_MS, forgetTracklists, readTracklist, rememberTracklist, tracklistExpiry, tracklistShownUntil } from "./tracklist-cache";
import type { TracklistSection } from "./tracklist";

const HOUR = 60 * 60 * 1000;
const sections: TracklistSection[] = [{ side: "A", items: [{ kind: "track", position: "A1", title: "Song", duration: "3:00" }] }];

afterEach(() => forgetTracklists());

describe("when a tracklist must go (six hours after Discogs sent it)", () => {
  const server = Date.parse("2026-11-26T12:00:00Z");

  it("keeps a tracklist just fetched for six hours, and one fetched two hours ago for four", () => {
    expect(tracklistExpiry(new Date(server).toISOString(), new Date(server).toUTCString(), server)).toBe(server + TRACKLIST_MAX_AGE_MS);
    expect(tracklistExpiry(new Date(server - 2 * HOUR).toISOString(), new Date(server).toUTCString(), server)).toBe(server + 4 * HOUR);
  });

  it("measures its age by the server's clock, so a device whose clock is off keeps it no longer", () => {
    // The device's clock is three hours ahead, or an hour behind: four hours left either way.
    const fetchedAt = new Date(server - 2 * HOUR).toISOString();
    const date = new Date(server).toUTCString();
    expect(tracklistExpiry(fetchedAt, date, server + 3 * HOUR)).toBe(server + 3 * HOUR + 4 * HOUR);
    expect(tracklistExpiry(fetchedAt, date, server - HOUR)).toBe(server - HOUR + 4 * HOUR);
  });

  it("without a Date header, reads the time it was fetched as is", () => {
    expect(tracklistExpiry(new Date(server - HOUR).toISOString(), null, server)).toBe(server + 5 * HOUR);
  });

  it("has no time left for one older than six hours, and no answer without a valid time", () => {
    expect(tracklistExpiry(new Date(server - 7 * HOUR).toISOString(), null, server)).toBe(server);
    expect(tracklistExpiry(undefined, null, server)).toBeNull();
    expect(tracklistExpiry("yesterday-ish", null, server)).toBeNull();
  });
});

describe("how long a tracklist just received stays on screen", () => {
  const now = Date.parse("2026-11-26T12:00:00Z");

  it("until it must go", () => {
    expect(tracklistShownUntil(now + 4 * HOUR, now)).toBe(now + 4 * HOUR);
  });

  it("six hours at most when its age is unknown, never for good", () => {
    expect(tracklistShownUntil(null, now)).toBe(now + TRACKLIST_MAX_AGE_MS);
  });

  it("not at all when it's already six hours old", () => {
    expect(tracklistShownUntil(now, now)).toBeNull();
    expect(tracklistShownUntil(now - HOUR, now)).toBeNull();
  });
});

describe("tracklists kept for the visit", () => {
  it("gives a kept tracklist back until it expires, then forgets it", () => {
    rememberTracklist(1, sections, 1_000, 0);
    expect(readTracklist(1, 999)?.sections).toBe(sections);
    expect(readTracklist(1, 1_000)).toBeNull();
    // Gone for good, even if asked about an earlier time.
    expect(readTracklist(1, 0)).toBeNull();
  });

  it("doesn't keep a tracklist that is already too old", () => {
    rememberTracklist(2, sections, 500, 500);
    expect(readTracklist(2, 0)).toBeNull();
  });

  it("forgets the oldest past 300 releases", () => {
    for (let id = 1; id <= 301; id++) rememberTracklist(id, sections, 10_000, 0);
    expect(readTracklist(1, 0)).toBeNull();
    expect(readTracklist(2, 0)).not.toBeNull();
    expect(readTracklist(301, 0)).not.toBeNull();
  });
});
