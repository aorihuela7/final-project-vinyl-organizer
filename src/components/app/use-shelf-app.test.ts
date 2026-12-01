import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installBrowser, json } from "@/test/browser-env";
import { renderHook } from "@/test/hook-runtime";
import type { RemoteState, CollectionRow, JobRow } from "@/lib/store/remote";
import { computeInitial, demoConfig, newFurniture, type StoredRecord } from "@/lib/shelf/model";
import { setPendingImport } from "@/lib/local/pending";
import type { RecordInput } from "@/lib/discogs/map";

/**
 * The app's state machine, run with a stand-in for React: Clerk, Supabase,
 * and the API routes are played by the test. Each test is one of the ways an
 * open tab can go wrong while the account changes under it.
 */

const env = vi.hoisted(() => ({
  auth: { isLoaded: true, isSignedIn: true as boolean | undefined, userId: "user_a" as string | null | undefined },
  clerk: {
    on: () => {},
    off: () => {},
    openSignUp: vi.fn(),
    session: { getToken: async () => "token" },
  },
  supabase: { from: () => ({}) },
  /** What the account has in the database, as loadRemote reads it. */
  account: { state: null as unknown },
}));

vi.mock("react", async () => await import("@/test/hook-runtime"));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => env.auth, useClerk: () => env.clerk }));
vi.mock("@/lib/supabase/browser", () => ({ useSupabase: () => env.supabase }));
vi.mock("@/i18n/client", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("@/lib/store/remote", () => ({
  loadRemote: vi.fn(async () => structuredClone(env.account.state)),
  loadSyncState: vi.fn(async () => {
    const state = env.account.state as { collection: unknown; activeJob: unknown };
    return structuredClone({ collection: state.collection, activeJob: state.activeJob });
  }),
  saveSetupRemote: vi.fn(),
  applyPlacementsRemote: vi.fn(),
  addRecordRemote: vi.fn(),
  lowerSyncedAtRemote: vi.fn(async () => {}),
  ensureLocationRemote: vi.fn(),
  setRecordLocationRemote: vi.fn(async () => {}),
}));
// Watched, not changed: when and how often the placement of records off the map is worked out.
vi.mock("@/lib/shelf/place-new", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/shelf/place-new")>();
  return { ...real, placeNewRecords: vi.fn(real.placeNewRecords), placeNewRecordsOnce: vi.fn(real.placeNewRecordsOnce) };
});

const remote = await import("@/lib/store/remote");
const placeNew = await import("@/lib/shelf/place-new");
const realPlaceNew = await vi.importActual<typeof import("@/lib/shelf/place-new")>("@/lib/shelf/place-new");
const { useShelfApp } = await import("./use-shelf-app");

const HOUR = 60 * 60 * 1000;
const T0 = new Date("2026-11-27T10:00:00Z").getTime();
const at = (ms: number) => new Date(T0 + ms).toISOString();

function record(i: number, origin: "import" | "added" = "import"): StoredRecord {
  return {
    id: `r${i}`,
    discogs_release_id: 1000 + i,
    discogs_instance_id: origin === "import" ? 2000 + i : null,
    artist: `Artist ${i}`,
    title: `Title ${i}`,
    year: 1970,
    label: "Label",
    genre: "Rock",
    styles: [],
    format_name: "Vinyl",
    format_qty: 1,
    format_descriptions: ["LP"],
    media: "vinyl",
    size_inches: 12,
    format_group: "lp",
    cover_url: null,
    thumb_url: null,
    discogs_url: `https://www.discogs.com/release/${1000 + i}`,
    date_added: null,
    origin,
    synced_at: at(0),
  } as StoredRecord;
}

/** An account as loadRemote reads it: the demo with its shelves unless told otherwise. */
function account(collection: Partial<CollectionRow> | null, extra: Partial<RemoteState> = {}): RemoteState {
  return {
    records: [],
    config: demoConfig(),
    placement: new Map(),
    collection: collection ? { id: "c1", source: "demo", discogs_username: "aorihuelar", last_synced_at: at(0), ...collection } : null,
    activeJob: null,
    lastJob: null,
    layoutAt: null,
    locations: [],
    ...extra,
  };
}

/** An account with its own Discogs collection, 20 records, and shelves. */
const ownCollection = () => account({ source: "discogs", discogs_username: "alice-records" }, { records: Array.from({ length: 20 }, (_, i) => record(i)) });

function job(over: Partial<JobRow> = {}): JobRow {
  return {
    id: "job1",
    status: "queued",
    source: "demo",
    discogs_username: "aorihuelar",
    next_page: 1,
    total_pages: null,
    items_total: null,
    items_done: 0,
    last_error: null,
    created_at: at(0),
    finished_at: null,
    ...over,
  };
}

const signedOut = () => ({ isLoaded: true, isSignedIn: false, userId: null });
/** Over six hours old by the test's clock. */
const isStaleNow = (iso: string | null | undefined) => !iso || Date.now() - Date.parse(iso) > 6 * HOUR;
const signedIn = (userId: string) => ({ isLoaded: true, isSignedIn: true, userId });

/** The demo route's answer: `n` LPs. */
function demoPayload(n = 5) {
  return {
    fetchedAt: at(0),
    records: Array.from({ length: n }, (_, i) => {
      const { id: _id, origin: _origin, synced_at: _synced, ...input } = record(5000 + i);
      void [_id, _origin, _synced];
      return input;
    }),
  };
}

/** Lets every pending promise, render, and effect run (no time passes). */
const settle = () => vi.advanceTimersByTimeAsync(0);

const open = (start: string | null = null) => renderHook((s: string | null) => useShelfApp(s), start);

let browser: ReturnType<typeof installBrowser>;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  browser = installBrowser();
  env.auth = { isLoaded: true, isSignedIn: true, userId: "user_a" };
  env.account.state = account({});
  env.clerk.openSignUp.mockReset();
  vi.mocked(remote.saveSetupRemote).mockReset().mockResolvedValue(undefined);
  vi.mocked(remote.applyPlacementsRemote).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a background sync in an open tab", () => {
  it("updates the collection the account has now, never the one the tab kept in memory", async () => {
    const app = open();
    await settle();
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.collection?.source).toBe("demo");

    // Two hours later, another tab starts from scratch and adds 40 records by hand.
    env.account.state = account(
      { source: "discogs", discogs_username: "aorihuelam", last_synced_at: at(2 * HOUR) },
      { records: Array.from({ length: 40 }, (_, i) => record(i, "added")) },
    );
    browser.answer(() => json({ code: "server" }, 500));

    // This tab stays open past six hours: its five-minute check runs, even hidden.
    browser.document.visibilityState = "hidden";
    await vi.advanceTimersByTimeAsync(6 * HOUR + 6 * 60 * 1000);

    // The demo it remembered is never imported over the account's collection.
    expect(browser.bodies("/api/import/start")).not.toContainEqual(expect.objectContaining({ source: "demo" }));
    // It shows the account's collection instead.
    expect(app.result().data?.collection?.discogs_username).toBe("aorihuelam");
    expect(app.result().data?.records).toHaveLength(40);
    app.unmount();
  });

  it("shows the account as it is now, quietly, when the server refuses a sync of a collection replaced meanwhile", async () => {
    // The tab reads a demo over six hours old; another device replaces it before the sync reaches the server.
    env.account.state = account({ last_synced_at: at(-7 * HOUR) });
    browser.answer((path, body) => {
      if (path !== "/api/import/start") return undefined;
      env.account.state = account({ source: "discogs", discogs_username: "aorihuelam", last_synced_at: at(0) }, { records: [record(1, "added")] });
      return (body as { sync?: boolean }).sync ? json({ code: "collection_changed" }, 409) : json({ job: job() });
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "demo", sync: true }]);
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.collection?.discogs_username).toBe("aorihuelam");
    expect(app.result().notice).toBeNull();
    app.unmount();
  });

  it("says nothing when an import of another collection, asked for elsewhere, retires it", async () => {
    env.account.state = account({ last_synced_at: at(-7 * HOUR) });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: job() });
      if (path === "/api/import/step") return json({ job: job({ status: "error", last_error: "replaced" }) });
      return undefined;
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/step")).toHaveLength(1);
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().notice).toBeNull();
    app.unmount();
  });

  it("“Update now” updates the account's collection, not the one on screen", async () => {
    const app = open();
    await settle();
    env.account.state = ownCollection();
    browser.answer((path) => (path === "/api/import/start" ? json({ job: job({ source: "discogs", discogs_username: "alice-records", status: "done" }) }) : undefined));
    app.result().syncNow();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "discogs", username: "alice-records", sync: true }]);
    expect(app.result().data?.collection?.discogs_username).toBe("alice-records");
    app.unmount();
  });
});

describe("records a sync places", () => {
  it("include any already off the map though there's room, after a boot with data over six hours old", async () => {
    // r5 never got its compartment: the tab that synced it closed before placing it.
    const own = ownCollection();
    const placement = computeInitial(own.records, own.config!).byPosition;
    placement.delete("r5");
    env.account.state = { ...own, placement, collection: { ...own.collection!, last_synced_at: at(-7 * HOUR) } };
    const done = job({ source: "discogs", discogs_username: "alice-records", status: "done", next_page: 2, total_pages: 1 });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: { ...done, status: "queued" } });
      if (path !== "/api/import/step") return undefined;
      env.account.state = { ...(env.account.state as RemoteState), collection: { ...own.collection!, last_synced_at: at(0) } };
      return json({ job: done });
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toHaveLength(1);
    expect(remote.applyPlacementsRemote).toHaveBeenCalledTimes(1);
    expect(app.result().data?.placement.has("r5")).toBe(true);
    expect(app.result().notice?.msg).toMatchObject({ key: "notices.newPlaced", vars: { count: 1 } });
    app.unmount();
  });

  it("go in after the map shows, worked out once, when the last sync was within six hours", async () => {
    // r5 never got its compartment, and the account was synced an hour ago: no sync now.
    const own = ownCollection();
    const placement = computeInitial(own.records, own.config!).byPosition;
    placement.delete("r5");
    env.account.state = { ...own, placement, collection: { ...own.collection!, last_synced_at: at(-HOUR) } };
    const worked = vi.mocked(placeNew.placeNewRecords);
    const reused = vi.mocked(placeNew.placeNewRecordsOnce);
    worked.mockClear();
    reused.mockClear();
    const app = open();
    // Whether the map was on screen when the placement was worked out.
    const mapShown: boolean[] = [];
    worked.mockImplementationOnce((...args) => {
      mapShown.push(app.result().status.kind === "ready" && !!app.result().data);
      return realPlaceNew.placeNewRecords(...args);
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toHaveLength(0);
    expect(mapShown).toEqual([true]);
    // Once: what the boot worked out is what's saved, not worked out again after reading the account again.
    expect(worked).toHaveBeenCalledTimes(1);
    expect(reused).toHaveBeenCalledTimes(1);
    expect(reused.mock.results[0]!.value).toBe(worked.mock.results[0]!.value);
    expect(remote.applyPlacementsRemote).toHaveBeenCalledTimes(1);
    expect(app.result().data?.placement.has("r5")).toBe(true);
    expect(app.result().notice?.msg).toMatchObject({ key: "notices.newPlaced", vars: { count: 1 } });
    app.unmount();
  });
});

describe("a background sync that fails", () => {
  it("goes on from the job it saved once the connection is back, though the browser never says it's online", async () => {
    const own = ownCollection();
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-7 * HOUR) } };
    const running = job({ source: "discogs", discogs_username: "alice-records", status: "running", total_pages: 2 });
    let connected = false;
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: running });
      if (path !== "/api/import/step") return undefined;
      if (!connected) return Promise.reject(new TypeError("Failed to fetch"));
      env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: new Date().toISOString() } };
      return json({ job: { ...running, status: "done", next_page: 3 } });
    });
    const app = open();
    // Every try of the boot's sync fails (about a minute): it pauses, with its job saved.
    await vi.advanceTimersByTimeAsync(70_000);
    expect(app.result().notice?.msg).toMatchObject({ key: "notices.syncPaused" });
    const tries = browser.bodies("/api/import/step").length;

    // A weak Wi-Fi or a server's bad minute: the connection comes back without an "online" event.
    connected = true;
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    browser.window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1000);
    // The same job goes on, instead of a new one from page 1.
    expect(browser.bodies("/api/import/start")).toHaveLength(1);
    expect(browser.bodies("/api/import/step").length).toBeGreaterThan(tries);
    expect(browser.bodies("/api/import/step").at(-1)).toEqual({ jobId: "job1" });
    expect(isStaleNow(app.result().data?.collection?.last_synced_at)).toBe(false);
    app.unmount();
  });

  it("tries again by itself after 1, 2, 4, 8 and 16 minutes, not every minute", async () => {
    env.account.state = account({ last_synced_at: at(-7 * HOUR) });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: job() });
      if (path === "/api/import/step") return json({ job: job({ status: "error", last_error: "discogs_busy" }) });
      return undefined;
    });
    const app = open();
    await settle();
    expect(browser.bodies("/api/import/start")).toHaveLength(1);
    // Half an hour of a busy Discogs, with the window getting focus every 30 seconds.
    for (let i = 0; i < 60; i++) {
      await vi.advanceTimersByTimeAsync(30_000);
      browser.window.dispatchEvent(new Event("focus"));
    }
    await settle();
    // The boot's sync, then one at 1, 3, 7 and 15 minutes; the next one is due at 31.
    expect(browser.bodies("/api/import/start")).toHaveLength(5);
    expect(app.result().notice?.msg).toMatchObject({ key: "notices.syncFailed" });

    // "Update now" doesn't wait.
    app.result().syncNow();
    await settle();
    expect(browser.bodies("/api/import/start")).toHaveLength(6);
    app.unmount();
  });
});

describe("an import left running", () => {
  it("isn't picked up hours later: the next visit starts a new sync, so the collection never counts as fresher than it is", async () => {
    // The tab closed at page 8 of 30 six hours ago.
    const own = ownCollection();
    const left = job({ id: "job-old", source: "discogs", discogs_username: "alice-records", status: "running", next_page: 9, total_pages: 30, created_at: at(-6 * HOUR) });
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-12 * HOUR) }, activeJob: left };
    const fresh = job({ id: "job-new", source: "discogs", discogs_username: "alice-records" });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: fresh });
      if (path !== "/api/import/step") return undefined;
      env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(0) } };
      return json({ job: { ...fresh, status: "done", next_page: 2, total_pages: 1 } });
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "discogs", username: "alice-records", sync: true }]);
    expect(browser.bodies("/api/import/step")).toEqual([{ jobId: "job-new" }]);
    expect(app.result().status.kind).toBe("ready");
    expect(isStaleNow(app.result().data?.collection?.last_synced_at)).toBe(false);
    app.unmount();
  });

  it("is picked up where it stopped when it started less than five hours ago", async () => {
    const own = ownCollection();
    const left = job({ id: "job-old", source: "discogs", discogs_username: "alice-records", status: "running", next_page: 9, total_pages: 9, created_at: at(-4 * HOUR) });
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-10 * HOUR) }, activeJob: left };
    browser.answer((path) => {
      if (path !== "/api/import/step") return undefined;
      env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-4 * HOUR) } };
      return json({ job: { ...left, status: "done", next_page: 10 } });
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toHaveLength(0);
    expect(browser.bodies("/api/import/step")).toEqual([{ jobId: "job-old" }]);
    app.unmount();
  });

  it("on the import screen hours later, starts the import again instead of going on", async () => {
    // A first import, with no shelf yet, whose tab closed six hours ago.
    env.account.state = account(null, { config: null, activeJob: job({ id: "job-old", source: "discogs", discogs_username: "alice-records", status: "running", created_at: at(-6 * HOUR) }) });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: job({ id: "job-new", source: "discogs", discogs_username: "alice-records" }) });
      // Still going: the next page after a pause.
      if (path === "/api/import/step") return json({ job: job({ id: "job-new", source: "discogs", discogs_username: "alice-records", status: "running", next_page: 2, total_pages: 30 }), retryAfterMs: 60_000 });
      return undefined;
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(100);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "discogs", username: "alice-records" }]);
    expect(new Set(browser.bodies("/api/import/step").map((b) => (b as { jobId: string }).jobId))).toEqual(new Set(["job-new"]));
    expect(app.result().status.kind).toBe("importing");
    app.unmount();
  });

  it("starts over, instead of going on, once the connection comes back hours after it dropped", async () => {
    const own = ownCollection();
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-7 * HOUR) } };
    const first = job({ id: "job1", source: "discogs", discogs_username: "alice-records", status: "running", total_pages: 2 });
    let connected = false;
    const steps: Array<{ jobId: string; at: number }> = [];
    browser.answer((path, body) => {
      if (path === "/api/import/start") return json({ job: browser.bodies(path).length === 1 ? first : { ...first, id: "job2", created_at: new Date().toISOString() } });
      if (path !== "/api/import/step") return undefined;
      const jobId = (body as { jobId: string }).jobId;
      steps.push({ jobId, at: Date.now() });
      if (!connected) return Promise.reject(new TypeError("Failed to fetch"));
      env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: new Date().toISOString() } };
      return json({ job: { ...first, id: jobId, status: "done", next_page: 3 } });
    });
    const app = open();
    // A laptop asleep with the sync paused: six hours without a connection.
    await vi.advanceTimersByTimeAsync(6 * HOUR);
    connected = true;
    browser.window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1000);
    // The job from before the sleep is never asked for once it's over five hours old (its last try may end a minute later).
    expect(steps.filter((s) => s.jobId === "job1").every((s) => s.at < T0 + 5 * HOUR + 2 * 60_000)).toBe(true);
    expect(browser.bodies("/api/import/start").at(-1)).toEqual({ source: "discogs", username: "alice-records", sync: true });
    expect(steps.at(-1)!.jobId).toBe("job2");
    expect(isStaleNow(app.result().data?.collection?.last_synced_at)).toBe(false);
    app.unmount();
  });
});

describe("records added by hand stay within six hours", () => {
  it("a sync that leaves some of them old (Discogs refused) is tried again after a wait, not at every check", async () => {
    const own = ownCollection();
    // Done, but the collection's sync time is still its oldest record added by hand, over six hours old.
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-7 * HOUR) } };
    const done = job({ source: "discogs", discogs_username: "alice-records", status: "done", next_page: 2, total_pages: 1 });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: { ...done, status: "queued" } });
      if (path === "/api/import/step") return json({ job: done });
      return undefined;
    });
    const app = open();
    await settle();
    expect(browser.bodies("/api/import/start")).toHaveLength(1);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(30_000);
      browser.window.dispatchEvent(new Event("focus"));
    }
    // Five minutes: after 1 and 3 minutes, not every minute.
    expect(browser.bodies("/api/import/start")).toHaveLength(3);
    app.unmount();
  });

  describe("in the browser demo", () => {
    /** A demo saved seven hours ago with three records added by hand, refreshed 9, 8 and 7 hours ago. */
    function savedDemo() {
      const records = [
        ...demoPayload(3).records.map((r) => ({ ...r, id: `d${r.discogs_instance_id}`, origin: "import" as const })),
        { ...record(1, "added"), id: "a9", discogs_release_id: 709, synced_at: at(-9 * HOUR) },
        { ...record(2, "added"), id: "a8", discogs_release_id: 708, synced_at: at(-8 * HOUR) },
        { ...record(3, "added"), id: "a7", discogs_release_id: 707, synced_at: at(-7 * HOUR) },
      ];
      const config = demoConfig(records);
      const placement = [...computeInitial(records, config).byPosition];
      browser.storage.set("ro:local-v1", JSON.stringify({ version: 2, records, fetchedAt: at(-7 * HOUR), config, placement, events: [], locations: [] }));
    }
    /** The demo route, and the release route answering with `release(id)`. */
    function routes(release: (id: number) => Response) {
      browser.answer((path) => {
        if (path === "/api/demo") return json({ ...demoPayload(3), fetchedAt: new Date().toISOString() });
        const id = /^\/api\/discogs\/release\?id=(\d+)$/.exec(path)?.[1];
        return id ? release(Number(id)) : undefined;
      });
    }
    const fresh = (id: number) => {
      const { id: _id, origin: _origin, synced_at: _synced, ...input } = { ...record(id, "added"), discogs_release_id: id, title: `Fresh ${id}` };
      void [_id, _origin, _synced];
      return json({ record: input, fetchedAt: new Date().toISOString() });
    };
    const releases = () => browser.requests.filter((r) => r.path.startsWith("/api/discogs/release")).map((r) => Number(r.path.split("=")[1]));

    it("refreshes them one at a time, oldest first, and stops once one is refused", async () => {
      env.auth = signedOut();
      savedDemo();
      let allowed = 1;
      routes((id) => (allowed-- > 0 ? fresh(id) : json({ code: "too_many", retryAfterMs: 40_000 }, 429)));
      const app = open();
      await settle();
      expect(releases()).toEqual([709, 708]);
      // The copy is as old as the record left as it was: still over six hours, so it's tried again after a wait.
      expect(app.result().data?.fetchedAt).toBe(at(-8 * HOUR));
      expect(app.result().data?.records.find((r) => r.id === "a9")?.title).toBe("Fresh 709");

      allowed = 10;
      await vi.advanceTimersByTimeAsync(30_000);
      browser.window.dispatchEvent(new Event("focus"));
      await settle();
      expect(releases()).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(31_000);
      browser.window.dispatchEvent(new Event("focus"));
      await settle();
      // The two left behind, oldest first; the one refreshed a minute ago waits for a later refresh.
      expect(releases().slice(2)).toEqual([708, 707]);
      expect(Date.now() - Date.parse(app.result().data!.fetchedAt!)).toBeLessThan(HOUR);
      app.unmount();
    });

    it("passes over one Discogs can't serve right now, and still refreshes the others", async () => {
      env.auth = signedOut();
      savedDemo();
      routes((id) => (id === 708 ? json({ code: "discogs_down" }, 502) : fresh(id)));
      const app = open();
      await settle();
      expect(releases()).toEqual([709, 708, 707]);
      expect(app.result().data?.records.find((r) => r.id === "a7")?.title).toBe("Fresh 707");
      // It keeps its copy, so the demo counts as old as it, and is refreshed again after a wait.
      expect(app.result().data?.fetchedAt).toBe(at(-8 * HOUR));
      app.unmount();
    });

    it("drops one whose release Discogs says twice is gone, and says so", async () => {
      env.auth = signedOut();
      savedDemo();
      routes((id) => (id === 708 ? json({ code: "release_not_found" }, 404) : fresh(id)));
      const app = open();
      await settle();
      // Asked once more before it's believed.
      expect(releases()).toEqual([709, 708, 708, 707]);
      expect(app.result().data?.records.some((r) => r.id === "a8")).toBe(false);
      expect(app.result().data?.placement.has("a8")).toBe(false);
      expect(Date.now() - Date.parse(app.result().data!.fetchedAt!)).toBeLessThan(HOUR);
      expect(app.result().notice).toMatchObject({ tone: "warning", msg: { key: "notices.addedGone", vars: { count: 1 } } });
      app.unmount();
    });

    it("keeps one Discogs says once is gone but has when asked again", async () => {
      env.auth = signedOut();
      savedDemo();
      let glitch = 1;
      routes((id) => (id === 708 && glitch-- > 0 ? json({ code: "release_not_found" }, 404) : fresh(id)));
      const app = open();
      await settle();
      expect(releases()).toEqual([709, 708, 708, 707]);
      expect(app.result().data?.records.find((r) => r.id === "a8")?.title).toBe("Fresh 708");
      expect(app.result().notice).toBeNull();
      app.unmount();
    });
  });
});

describe("records added by hand gone from Discogs", () => {
  /** The account's own collection, all on its shelves, last synced seven hours ago; its sync's one step says `removed`. */
  function syncThatRemoves(removed: number, unplaced: string[] = []) {
    const own = ownCollection();
    const placement = computeInitial(own.records, own.config!).byPosition;
    for (const id of unplaced) placement.delete(id);
    env.account.state = { ...own, placement, collection: { ...own.collection!, last_synced_at: at(-7 * HOUR) } };
    const done = job({ source: "discogs", discogs_username: "alice-records", status: "done", next_page: 2, total_pages: 1 });
    browser.answer((path) => {
      if (path === "/api/import/start") return json({ job: { ...done, status: "queued" } });
      if (path !== "/api/import/step") return undefined;
      // The sync deleted those records: the account no longer has them.
      const records = own.records.slice(0, own.records.length - removed);
      const kept = new Map([...placement].filter(([id]) => records.some((r) => r.id === id)));
      env.account.state = { ...own, records, placement: kept, collection: { ...own.collection!, last_synced_at: at(0) } };
      return json({ job: done, removed });
    });
  }

  it("are said after the sync that took them off, with how many", async () => {
    syncThatRemoves(2);
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.result().data?.records).toHaveLength(18);
    expect(app.result().notice).toMatchObject({ tone: "warning", msg: { key: "notices.addedGone", vars: { count: 2 } } });
    app.unmount();
  });

  it("are said under the sync's other notice, which keeps its moves", async () => {
    // r5 is off the map and fits: the sync places it, and its notice lists the move.
    syncThatRemoves(1, ["r5"]);
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.result().notice).toMatchObject({
      msg: { key: "notices.newPlaced", vars: { count: 1 } },
      also: { key: "notices.addedGone", vars: { count: 1 } },
    });
    expect(app.result().notice?.moves).toHaveLength(1);
    app.unmount();
  });

  it("aren't mentioned when the sync took nothing off", async () => {
    syncThatRemoves(0);
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.result().notice).toBeNull();
    app.unmount();
  });
});

describe("a record added by hand", () => {
  /** Release 777 as the release route gives it. */
  const input = (): RecordInput => {
    const { id: _id, origin: _origin, synced_at: _synced, ...rest } = { ...record(77, "added"), discogs_release_id: 777, discogs_instance_id: null };
    void [_id, _origin, _synced];
    return rest as RecordInput;
  };

  it("is stored with the time its data came from Discogs, and brings the collection's sync time back to it", async () => {
    const own = ownCollection();
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(0) } };
    vi.mocked(remote.addRecordRemote).mockImplementation(async (_client, _user, rec, syncedAt) => ({ ...rec, id: "new-1", origin: "added", synced_at: syncedAt }));
    const app = open();
    await settle();
    // Chosen from a copy Discogs sent five minutes before the collection's last sync.
    const result = await app.result().addRecord(input(), at(-5 * 60_000));
    await settle();
    expect(result?.stored.synced_at).toBe(at(-5 * 60_000));
    expect(vi.mocked(remote.addRecordRemote).mock.calls[0]![3]).toBe(at(-5 * 60_000));
    expect(remote.lowerSyncedAtRemote).toHaveBeenCalledWith(env.supabase, "c1", at(-5 * 60_000));
    expect(app.result().data?.collection?.last_synced_at).toBe(at(-5 * 60_000));
    app.unmount();
  });

  it("signed in, without the server's time for its data, is stored with the database's time, never this device's", async () => {
    const own = ownCollection();
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-HOUR) } };
    vi.mocked(remote.addRecordRemote).mockImplementation(async (_client, _user, rec) => ({ ...rec, id: "new-3", origin: "added", synced_at: at(-1000) }));
    vi.mocked(remote.lowerSyncedAtRemote).mockClear();
    const app = open();
    await settle();
    await app.result().addRecord(input(), null);
    await settle();
    // No time given: the column's default, the database's now().
    expect(vi.mocked(remote.addRecordRemote).mock.calls.at(-1)![3]).toBeUndefined();
    expect(remote.lowerSyncedAtRemote).not.toHaveBeenCalled();
    expect(app.result().data?.collection?.last_synced_at).toBe(at(-HOUR));
    app.unmount();
  });

  it("never brings the collection's sync time back more than a day, on screen as in the database", async () => {
    // The nightly purge empties accounts whose sync time is over 90 days old.
    const own = ownCollection();
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(0) } };
    vi.mocked(remote.addRecordRemote).mockImplementation(async (_client, _user, rec, syncedAt) => ({ ...rec, id: "new-2", origin: "added", synced_at: syncedAt }));
    const app = open();
    await settle();
    await app.result().addRecord(input(), at(-100 * 24 * HOUR));
    await settle();
    expect(vi.mocked(remote.lowerSyncedAtRemote).mock.calls.at(-1)).toEqual([env.supabase, "c1", at(-24 * HOUR)]);
    expect(app.result().data?.collection?.last_synced_at).toBe(at(-24 * HOUR));
    app.unmount();
  });

  it("names the release of the record its notice talks about, for the Discogs link next to it", async () => {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json(demoPayload(3)) : undefined));
    const app = open("demo");
    await settle();
    const added = await app.result().addRecord(input(), at(0));
    await settle();
    expect(await app.result().removeRecord(added!.stored.id)).toBe(true);
    await settle();
    expect(app.result().notice).toMatchObject({ msg: { key: "notices.removed", vars: { title: "Title 77" } }, releaseId: 777 });
    app.unmount();
  });

  it("in the browser demo, makes the demo count as old as the record's data", async () => {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json({ ...demoPayload(3), fetchedAt: at(0) }) : undefined));
    const app = open("demo");
    await settle();
    await app.result().addRecord(input(), at(-HOUR));
    await settle();
    expect(app.result().data?.records.find((r) => r.discogs_release_id === 777)?.synced_at).toBe(at(-HOUR));
    expect(app.result().data?.fetchedAt).toBe(at(-HOUR));
    expect(JSON.parse(browser.storage.get("ro:local-v1")!).fetchedAt).toBe(at(-HOUR));
    app.unmount();
  });
});

describe("one sync at a time", () => {
  it("doesn't start a second sync while the first one is still being started", async () => {
    env.account.state = account({ last_synced_at: at(-7 * HOUR) });
    browser.answer(async (path) => {
      if (path === "/api/import/start") {
        await new Promise((r) => setTimeout(r, 1500));
        return json({ job: job() });
      }
      if (path === "/api/import/step") return json({ job: job({ status: "done", next_page: 2, total_pages: 1 }) });
      return undefined;
    });
    const app = open();
    await settle();
    // The boot started a sync; the window gets focus before the server answered.
    browser.window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(browser.bodies("/api/import/start")).toHaveLength(1);
    app.unmount();
  });
});

describe("another account in the same tab", () => {
  it("never resumes the previous account's lost import", async () => {
    // Account A: an import is running and has no shelf yet, and the connection drops for good.
    env.account.state = account(null, { config: null, activeJob: job({ source: "discogs", discogs_username: "alice-records", status: "running" }) });
    browser.answer((path) => (path === "/api/import/step" ? Promise.reject(new TypeError("Failed to fetch")) : undefined));
    const app = open();
    await settle();
    await vi.advanceTimersByTimeAsync(70_000);
    expect(app.result().status).toMatchObject({ kind: "importing", lost: true });

    // B signs in on the same tab and sees their shelf.
    env.auth = signedIn("user_b");
    env.account.state = account({ id: "c2" }, { records: [record(1)] });
    app.rerender(null);
    await settle();
    expect(app.result().status.kind).toBe("ready");

    // Back online: A's import isn't picked up under B's session.
    browser.answer((path) => (path === "/api/import/step" ? json({ code: "not_found" }, 404) : undefined));
    const stepsBefore = browser.bodies("/api/import/step").length;
    browser.window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.result().status.kind).toBe("ready");
    expect(browser.bodies("/api/import/step")).toHaveLength(stepsBefore);
    app.unmount();
  });
});

describe("a sync and the user's saves", () => {
  const otherShelves = () => ({ ...demoConfig(), furniture: [newFurniture("tower_1x5", 0, "lp", "New tower")] });

  it("doesn't start while a save is on its way", async () => {
    // Over six hours old one minute after the app opened.
    env.account.state = account({ last_synced_at: at(-6 * HOUR + 30_000) });
    const app = open();
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.mocked(remote.saveSetupRemote).mockImplementationOnce(() => new Promise((r) => setTimeout(r, 15_000)));
    void app.result().generateMap(otherShelves());
    await vi.advanceTimersByTimeAsync(5000);
    // The window gets focus while Generate map saves.
    browser.window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toEqual([]);
    // Once it's saved, the next focus updates from Discogs.
    await vi.advanceTimersByTimeAsync(30_000);
    browser.window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "demo", sync: true }]);
    app.unmount();
  });

  it("never puts back the shelves it read before a save that landed meanwhile", async () => {
    env.account.state = account({ last_synced_at: at(-7 * HOUR) });
    // The sync's last page brings one new record, a second after it starts.
    browser.answer(async (path) => {
      if (path === "/api/import/start") return json({ job: job() });
      if (path !== "/api/import/step") return undefined;
      await new Promise((r) => setTimeout(r, 1000));
      const state = env.account.state as RemoteState;
      env.account.state = { ...state, records: [...state.records, record(99)] };
      return json({ job: job({ status: "done", next_page: 2, total_pages: 1 }) });
    });
    // Saving the shelves takes two seconds; placing the new record, three.
    vi.mocked(remote.saveSetupRemote).mockImplementation(async (_client, config, placement) => {
      await new Promise((r) => setTimeout(r, 2000));
      env.account.state = { ...(env.account.state as RemoteState), config, placement: new Map(placement) };
    });
    vi.mocked(remote.applyPlacementsRemote).mockImplementation(async (_client, placement) => {
      await new Promise((r) => setTimeout(r, 3000));
      env.account.state = { ...(env.account.state as RemoteState), placement: new Map(placement) };
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(500);
    // The boot's sync is on its last page when the user presses Generate map with other shelves.
    const saved = app.result().generateMap(otherShelves());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await saved).toBe(true);
    // The new shelves stay on screen, with the sync's new record placed on them.
    expect(app.result().data?.config?.furniture.map((f) => f.name)).toEqual(["New tower"]);
    expect(app.result().data?.placement.has("r99")).toBe(true);
    app.unmount();
  });

  it("waits for a save without asking again and again while the page is hidden, then places what the sync brought", async () => {
    env.account.state = account({ last_synced_at: at(-7 * HOUR) });
    browser.answer(async (path) => {
      if (path === "/api/import/start") return json({ job: job() });
      if (path !== "/api/import/step") return undefined;
      await new Promise((r) => setTimeout(r, 1000));
      const state = env.account.state as RemoteState;
      env.account.state = { ...state, records: [...state.records, record(99)] };
      return json({ job: job({ status: "done", next_page: 2, total_pages: 1 }) });
    });
    let release!: () => void;
    vi.mocked(remote.saveSetupRemote).mockImplementationOnce(async (_client, config, placement) => {
      await new Promise<void>((r) => (release = r));
      env.account.state = { ...(env.account.state as RemoteState), config, placement: new Map(placement) };
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(500);
    // Generate map is saving when the sync's last page comes back; then the page is left.
    const saved = app.result().generateMap(otherShelves());
    await vi.advanceTimersByTimeAsync(2000);
    app.hide();
    const timers = vi.spyOn(globalThis, "setTimeout");
    await vi.advanceTimersByTimeAsync(5000);
    expect(timers.mock.calls.filter(([, ms]) => ms === 200)).toHaveLength(0);
    timers.mockRestore();
    release();
    app.show();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await saved).toBe(true);
    expect(app.result().data?.config?.furniture.map((f) => f.name)).toEqual(["New tower"]);
    expect(app.result().data?.placement.has("r99")).toBe(true);
    app.unmount();
  });
});

describe("the busy demo", () => {
  it("stops trying once someone signs in, and never leaves their account behind a spinner or an error", async () => {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json({ code: "too_many", retryAfterMs: 5000 }, 429) : undefined));
    const app = open("demo");
    await settle();
    expect(app.result().status).toMatchObject({ kind: "loading", message: { key: "errors.demoBusy" } });

    // They sign in from the header to their own account, with a collection and shelves.
    env.auth = signedIn("user_a");
    env.account.state = ownCollection();
    app.rerender("demo");
    await settle();
    const shown = app.result().status.kind;
    expect(["ready", "confirmReplace"]).toContain(shown);

    // The demo's next tries, and its two minutes, change nothing on their screen.
    await vi.advanceTimersByTimeAsync(130_000);
    expect(app.result().status.kind).toBe(shown);
    expect(browser.bodies("/api/import/start")).toEqual([]);
    app.unmount();
  });

  it("waits longer each time it tries again: 5, 10, then 20 seconds, for two minutes", async () => {
    env.auth = signedOut();
    // The server asks for one second; the demo still backs off.
    browser.answer((path) => (path === "/api/demo" ? json({ code: "discogs_down", retryAfterMs: 1000 }, 502) : undefined));
    const app = open("demo");
    await settle();
    await vi.advanceTimersByTimeAsync(130_000);
    // At 0, 5, 15, 35, 55, 75, 95 and 115 seconds; then it says it couldn't.
    expect(browser.bodies("/api/demo")).toHaveLength(8);
    expect(app.result().status).toMatchObject({ kind: "error", retry: "demo" });
    app.unmount();
  });

  it("asks before replacing an account's collection with the demo", async () => {
    env.account.state = ownCollection();
    const app = open();
    await settle();
    expect(app.result().status.kind).toBe("ready");
    app.result().startDemo();
    await settle();
    expect(app.result().status).toMatchObject({ kind: "confirmReplace", target: { source: "demo" }, count: 20, current: "discogs" });
    expect(browser.bodies("/api/import/start")).toEqual([]);
    app.unmount();
  });
});

describe("?start=demo", () => {
  it("is answered once: signing in after the browser demo opened shows the account, without asking about the demo", async () => {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json(demoPayload()) : undefined));
    const app = open("demo");
    await settle();
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().mode).toBe("local");

    env.auth = signedIn("user_a");
    env.account.state = ownCollection();
    app.rerender(null);
    await settle();
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.collection?.discogs_username).toBe("alice-records");
    app.unmount();
  });
});

describe("a collection asked for before signing up", () => {
  /** An account without a collection opens the app at `href`; the import it starts finds no such Discogs user. */
  const signUpReturn = async (href: string) => {
    browser.window.location.href = href;
    env.account.state = account(null, { config: null });
    browser.answer((path) => (path === "/api/import/start" ? json({ job: job({ source: "discogs", discogs_username: "xuser", status: "error", last_error: "user_not_found" }) }) : undefined));
    const app = open();
    await vi.advanceTimersByTimeAsync(1000);
    return app;
  };

  it("is imported when its sign-up comes back with its nonce", async () => {
    const nonce = setPendingImport("xuser");
    const app = await signUpReturn(`http://localhost:3000/app?pending=${nonce}`);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "discogs", username: "xuser" }]);
    expect(app.result().status).toMatchObject({ kind: "onboarding", username: "xuser" });
    // Answered: a reload doesn't start it again.
    expect(browser.window.location.href).toBe("http://localhost:3000/app");
    expect(browser.storage.has("ro:pending-import")).toBe(false);
    app.unmount();
  });

  it("is never imported into an account that signed in some other way, and is dropped", async () => {
    // Someone typed “xuser”, then closed the sign-up; the next person signs up from the header.
    setPendingImport("xuser");
    const app = await signUpReturn("http://localhost:3000/app");
    expect(browser.bodies("/api/import/start")).toEqual([]);
    expect(app.result().status).toEqual({ kind: "onboarding" });
    expect(browser.storage.has("ro:pending-import")).toBe(false);
    app.unmount();
  });

  it("waits for the account when Clerk reports it after the page opened as the browser demo", async () => {
    const nonce = setPendingImport("xuser");
    browser.window.location.href = `http://localhost:3000/app?pending=${nonce}`;
    // Clerk is still loading, and the cookie says nobody was signed in yet: the app opens as the browser demo.
    env.auth = { isLoaded: false, isSignedIn: undefined, userId: undefined };
    const app = open();
    await settle();
    expect(app.result().mode).toBe("local");
    // Then Clerk says who signed up: the account imports what was asked for.
    env.auth = signedIn("user_a");
    env.account.state = account(null, { config: null });
    browser.answer((path) => (path === "/api/import/start" ? json({ job: job({ source: "discogs", discogs_username: "xuser", status: "error", last_error: "user_not_found" }) }) : undefined));
    app.rerender(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/import/start")).toEqual([{ source: "discogs", username: "xuser" }]);
    app.unmount();
  });
});

describe("the demo open in two tabs", () => {
  it("follows the other tab when it clears the demo, instead of writing it back", async () => {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json(demoPayload()) : undefined));
    const app = open("demo");
    await settle();
    expect(app.result().status.kind).toBe("ready");
    const key = [...browser.storage.keys()].find((k) => k.startsWith("ro:local"))!;
    expect(key).toBeTruthy();

    // The other tab pressed "Start over" (or saved the demo into a new account).
    browser.storage.delete(key);
    browser.window.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: null }));
    await settle();
    expect(app.result().status.kind).toBe("onboarding");
    expect(app.result().data).toBeNull();

    // Nothing this tab does afterwards brings the old demo back.
    await app.result().takeOut("d7000", "Gig bag");
    await settle();
    expect(browser.storage.has(key)).toBe(false);
    app.unmount();
  });

  it("follows what the other tab saved while Next kept this page hidden, so its next change keeps it", async () => {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json(demoPayload()) : undefined));
    const app = open("demo");
    await settle();
    expect(app.result().status.kind).toBe("ready");
    // This tab's app is hidden (the brand link) while the other tab takes a record out: no event reaches it.
    app.hide();
    const saved = JSON.parse(browser.storage.get("ro:local-v1")!) as { records: StoredRecord[]; locations: Array<{ id: string; name: string }> };
    saved.records[0] = { ...saved.records[0]!, temp_location_id: "loc-x", taken_out_at: at(0) };
    saved.locations = [{ id: "loc-x", name: "Gig bag" }];
    browser.storage.set("ro:local-v1", JSON.stringify(saved));
    app.show();
    await settle();
    expect(app.result().data?.records[0]?.temp_location_id).toBe("loc-x");
    // This tab's next change keeps the other tab's.
    await app.result().takeOut(app.result().data!.records[1]!.id, "Gig bag");
    await settle();
    const after = JSON.parse(browser.storage.get("ro:local-v1")!) as { records: StoredRecord[] };
    expect(after.records.filter((r) => r.temp_location_id)).toHaveLength(2);
    app.unmount();
  });
});

describe("without Clerk", () => {
  it("doesn't keep a choice for a sign-up that can't open, which Clerk would pop up later", async () => {
    env.auth = { isLoaded: false, isSignedIn: undefined, userId: undefined };
    const app = open();
    await vi.advanceTimersByTimeAsync(9000);
    expect(app.result().authUnavailable).toBe(true);
    app.result().importDiscogs("alice");
    app.result().startFromZero();
    expect(env.clerk.openSignUp).not.toHaveBeenCalled();
    expect(browser.storage.has("ro:pending-import")).toBe(false);
    app.unmount();
  });
});

describe("a browser demo this browser can't save", () => {
  /** From now on localStorage refuses every write (full, or blocked), as Safari's can. */
  const refuseWrites = () =>
    vi.stubGlobal("localStorage", {
      ...globalThis.localStorage,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
  const warning = { key: "notices.localSaveFailed" };
  /** Release 778 as the release route gives it. */
  const input = (): RecordInput => {
    const { id: _id, origin: _origin, synced_at: _synced, ...rest } = { ...record(78, "added"), discogs_release_id: 778, discogs_instance_id: null };
    void [_id, _origin, _synced];
    return rest as RecordInput;
  };
  async function demo() {
    env.auth = signedOut();
    browser.answer((path) => (path === "/api/demo" ? json(demoPayload(5)) : undefined));
    const app = open("demo");
    await settle();
    expect(app.result().status.kind).toBe("ready");
    return app;
  }

  it("shows the demo with the warning, not as ready, when it can't be saved from the start", async () => {
    refuseWrites();
    const app = await demo();
    expect(app.result().data?.records).toHaveLength(5);
    expect(app.result().notice?.msg).toMatchObject(warning);
    app.unmount();
  });

  it("changes nothing, and keeps the warning, when taking out or putting back can't be saved", async () => {
    const app = await demo();
    const id = app.result().data!.records[0]!.id;
    refuseWrites();
    expect(await app.result().takeOut(id, "Gig bag")).toBeNull();
    await settle();
    expect(app.result().data!.records.find((r) => r.id === id)!.temp_location_id ?? null).toBeNull();
    expect(app.result().notice?.msg).toMatchObject(warning);
    app.unmount();

    // Taken out while it could save, then put back once it can't.
    browser = installBrowser();
    const again = await demo();
    expect(await again.result().takeOut(id, "Gig bag")).not.toBeNull();
    await settle();
    refuseWrites();
    expect(await again.result().putBack(id)).toBe(false);
    await settle();
    expect(again.result().data!.records.find((r) => r.id === id)!.temp_location_id).toBeTruthy();
    expect(again.result().notice?.msg).toMatchObject(warning);
    again.unmount();
  });

  it("doesn't add a record, nor say it did, when it can't be saved", async () => {
    const app = await demo();
    refuseWrites();
    expect(await app.result().addRecord(input(), at(0))).toBeNull();
    await settle();
    expect(app.result().data!.records.some((r) => r.discogs_release_id === 778)).toBe(false);
    expect(app.result().notice?.msg).toMatchObject(warning);
    app.unmount();
  });

  it("keeps a record added by hand, and the Undo with the warning, when removing it can't be saved", async () => {
    const app = await demo();
    const added = await app.result().addRecord(input(), at(0));
    await settle();
    const undo = app.result().notice!.undo!;
    expect(undo.recordId).toBe(added!.stored.id);
    refuseWrites();
    expect(await app.result().removeRecord(undo.recordId, undo.moves)).toBe(false);
    await settle();
    expect(app.result().data!.records.some((r) => r.id === undo.recordId)).toBe(true);
    expect(app.result().notice?.msg).toMatchObject(warning);
    expect(app.result().notice?.undo).toEqual(undo);
    app.unmount();
  });
});

describe("a page Next keeps alive, hidden, then shown again", () => {
  // After a client-side navigation (the brand link, Back), Next keeps /app inside React's <Activity>: its effects are
  // cleaned up and its state stays; coming back runs them again. Work started before goes on then, as if the page had
  // never been left; a page dropped for good never goes on.

  it("shows the demo that loaded while the page was hidden, saved", async () => {
    env.auth = signedOut();
    browser.answer(async (path) => {
      if (path !== "/api/demo") return undefined;
      await new Promise((r) => setTimeout(r, 3000));
      return json(demoPayload());
    });
    const app = open("demo");
    await settle();
    expect(app.result().status).toMatchObject({ kind: "loading", message: { key: "app.loadingDemo" } });
    // The visitor taps the brand link while the demo loads, and comes back with Back once it has.
    app.hide();
    await vi.advanceTimersByTimeAsync(5000);
    app.show();
    await settle();
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.records).toHaveLength(5);
    expect(browser.storage.has("ro:local-v1")).toBe(true);
    app.unmount();
  });

  it("tries a busy demo again once the page is shown again, not while it's hidden, and keeps its two minutes for then", async () => {
    env.auth = signedOut();
    let busy = true;
    browser.answer((path) => (path !== "/api/demo" ? undefined : busy ? json({ code: "too_many" }, 429) : json(demoPayload())));
    const app = open("demo");
    await settle();
    expect(app.result().status).toMatchObject({ kind: "loading", message: { key: "errors.demoBusy" } });
    // At the fair: the visitor leaves for three minutes, and the crowd thins out meanwhile.
    app.hide();
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    busy = false;
    expect(browser.bodies("/api/demo")).toHaveLength(1);
    app.show();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.bodies("/api/demo")).toHaveLength(2);
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.records).toHaveLength(5);
    app.unmount();
  });

  it("signed in, shows the shelf that loaded while the page was hidden", async () => {
    env.account.state = ownCollection();
    vi.mocked(remote.loadRemote).mockImplementationOnce(async () => {
      await new Promise((r) => setTimeout(r, 2000));
      return structuredClone(env.account.state) as RemoteState;
    });
    const app = open();
    await settle();
    expect(app.result().status).toMatchObject({ kind: "loading", message: { key: "app.loadingShelf" } });
    app.hide();
    await vi.advanceTimersByTimeAsync(5000);
    app.show();
    await settle();
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.records).toHaveLength(20);
    app.unmount();
  });

  it("goes on with an import on the progress screen once the page is shown again, and steps no further while hidden", async () => {
    // A first import, with no shelf yet: three pages, a second apart.
    const importing = (over: Partial<JobRow>) => job({ source: "discogs", discogs_username: "alice-records", status: "running", total_pages: 3, ...over });
    env.account.state = account(null, { config: null, activeJob: importing({ next_page: 1 }) });
    browser.answer((path) => {
      if (path !== "/api/import/step") return undefined;
      const page = browser.bodies(path).length + 1;
      if (page <= 3) return json({ job: importing({ next_page: page }), retryAfterMs: 1000 });
      env.account.state = ownCollection();
      return json({ job: importing({ status: "done", next_page: 4 }) });
    });
    const app = open();
    await settle();
    expect(app.result().status.kind).toBe("importing");
    app.hide();
    await vi.advanceTimersByTimeAsync(10_000);
    const whileHidden = browser.bodies("/api/import/step").length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(browser.bodies("/api/import/step")).toHaveLength(whileHidden);
    expect(app.result().status.kind).toBe("importing");
    app.show();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(app.result().status.kind).toBe("ready");
    expect(app.result().data?.collection?.discogs_username).toBe("alice-records");
    app.unmount();
  });

  it("ends a background sync that was cut short, instead of leaving “Updating…” up for good", async () => {
    const own = ownCollection();
    env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: at(-7 * HOUR) } };
    browser.answer(async (path) => {
      if (path === "/api/import/start") return json({ job: job({ source: "discogs", discogs_username: "alice-records" }) });
      if (path !== "/api/import/step") return undefined;
      await new Promise((r) => setTimeout(r, 2000));
      env.account.state = { ...own, collection: { ...own.collection!, last_synced_at: new Date().toISOString() } };
      return json({ job: job({ source: "discogs", discogs_username: "alice-records", status: "done", next_page: 2, total_pages: 1 }) });
    });
    const app = open();
    await vi.advanceTimersByTimeAsync(500);
    expect(app.result().syncJob).not.toBeNull();
    app.hide();
    await vi.advanceTimersByTimeAsync(5000);
    app.show();
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.result().syncJob).toBeNull();
    expect(isStaleNow(app.result().data?.collection?.last_synced_at)).toBe(false);
    app.unmount();
  });

  it("never goes on once Next drops the page for good: a new page follows the import alone", async () => {
    // A sync left running in the account, a page a second.
    const own = ownCollection();
    const running = (page: number) => job({ id: "job1", source: "discogs", discogs_username: "alice-records", status: "running", next_page: page, total_pages: 100 });
    env.account.state = { ...own, activeJob: running(1) };
    browser.answer((path) => (path === "/api/import/step" ? json({ job: running(browser.bodies(path).length + 1), retryAfterMs: 1000 }) : undefined));
    const first = open();
    await vi.advanceTimersByTimeAsync(3500);
    // Hidden, then dropped (other pages were visited); the app opened again is a new page.
    first.hide();
    first.unmount();
    const before = browser.bodies("/api/import/step").length;
    const second = open();
    await vi.advanceTimersByTimeAsync(10_000);
    // One page a second, from one loop: not two loops on the same job.
    expect(browser.bodies("/api/import/step").length - before).toBeLessThanOrEqual(11);
    second.unmount();
  });
});

describe("a save whose answer comes after the tab changed hands", () => {
  /** A browser demo left in this browser (d0–d2), and the account's own collection on screen. */
  async function accountOverDemo() {
    const records = demoPayload(3).records.map((r, i) => ({ ...r, id: `d${i}`, origin: "import" as const }));
    const config = demoConfig(records);
    browser.storage.set(
      "ro:local-v1",
      JSON.stringify({ version: 2, records, fetchedAt: at(0), config, placement: [...computeInitial(records, config).byPosition], events: [], locations: [] }),
    );
    const own = ownCollection();
    env.account.state = { ...own, placement: computeInitial(own.records, own.config!).byPosition };
    const app = open();
    await settle();
    expect(app.result().data?.collection?.discogs_username).toBe("alice-records");
    return app;
  }
  const otherShelves = () => ({ ...demoConfig(), furniture: [newFurniture("tower_1x5", 0, "lp", "New tower")] });
  const localDemo = () => (JSON.parse(browser.storage.get("ro:local-v1")!) as { records: StoredRecord[] }).records.map((r) => r.id);

  it("shows nothing of the account once the browser demo took over, and never saves it into the demo", async () => {
    const app = await accountOverDemo();
    let release!: () => void;
    vi.mocked(remote.saveSetupRemote).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const saved = app.result().generateMap(otherShelves());
    await settle();
    // Signed out in another tab while the save is on its way: this tab shows the browser demo.
    env.auth = signedOut();
    app.rerender(null);
    await settle();
    expect(app.result().data?.records.map((r) => r.id)).toEqual(["d0", "d1", "d2"]);

    release();
    expect(await saved).toBe(false);
    await settle();
    expect(app.result().data?.records.map((r) => r.id)).toEqual(["d0", "d1", "d2"]);
    expect(app.result().notice).toBeNull();
    // The demo's next change saves the demo, not the account.
    await app.result().takeOut("d0", "Gig bag");
    await settle();
    expect(localDemo()).toEqual(["d0", "d1", "d2"]);
    app.unmount();
  });

  it("shows a record taken out on another account's screen nowhere", async () => {
    const app = await accountOverDemo();
    let release!: () => void;
    vi.mocked(remote.setRecordLocationRemote).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    vi.mocked(remote.ensureLocationRemote).mockResolvedValueOnce({ id: "loc-1", name: "Gig bag" });
    const taken = app.result().takeOut("r0", "Gig bag");
    await settle();
    env.auth = signedIn("user_b");
    env.account.state = account({ id: "c2" }, { records: [record(1)] });
    app.rerender(null);
    await settle();
    release();
    expect(await taken).toBeNull();
    await settle();
    expect(app.result().data?.collection?.id).toBe("c2");
    expect(app.result().data?.locations).toEqual([]);
    expect(app.result().notice).toBeNull();
    app.unmount();
  });

  it("shows a map saved while the page was hidden once it's shown again", async () => {
    const app = await accountOverDemo();
    let release!: () => void;
    vi.mocked(remote.saveSetupRemote).mockImplementationOnce(async (_client, config, placement) => {
      await new Promise<void>((r) => (release = r));
      env.account.state = { ...(env.account.state as RemoteState), config, placement: new Map(placement) };
    });
    const saved = app.result().generateMap(otherShelves());
    await settle();
    app.hide();
    release();
    await vi.advanceTimersByTimeAsync(1000);
    app.show();
    expect(await saved).toBe(true);
    await settle();
    expect(app.result().data?.config?.furniture.map((f) => f.name)).toEqual(["New tower"]);
    expect(app.result().notice?.msg).toMatchObject({ key: "notices.mapUpdated" });
    app.unmount();
  });
});

describe("a tab whose collection was replaced elsewhere while its copy is still fresh", () => {
  /** Another device started from scratch a minute after this tab opened: a new collection, freshly synced. */
  const replacedElsewhere = () =>
    account({ id: "c2", source: "discogs", discogs_username: "aorihuelam", last_synced_at: at(60_000) }, { records: [record(1, "added")] });

  it("shows the account's new collection, quietly, when the tab gets focus", async () => {
    env.account.state = ownCollection();
    const app = open();
    await settle();
    expect(app.result().data?.collection?.discogs_username).toBe("alice-records");
    env.account.state = replacedElsewhere();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    browser.window.dispatchEvent(new Event("focus"));
    await settle();
    expect(app.result().data?.collection?.discogs_username).toBe("aorihuelam");
    expect(app.result().data?.records).toHaveLength(1);
    expect(app.result().notice).toBeNull();
    // Still within six hours: nothing to update from Discogs.
    expect(browser.bodies("/api/import/start")).toEqual([]);
    app.unmount();
  });

  it("looks at most once a minute, and says nothing when it can't look", async () => {
    // Every record on its shelf: the boot has nothing to place, so nothing to say.
    const own = ownCollection();
    env.account.state = { ...own, placement: computeInitial(own.records, own.config!).byPosition };
    const app = open();
    await settle();
    const looks = vi.mocked(remote.loadSyncState);
    looks.mockClear();
    browser.window.dispatchEvent(new Event("focus"));
    browser.document.visibilityState = "hidden";
    browser.document.visibilityState = "visible";
    browser.document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(looks).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    browser.window.dispatchEvent(new Event("focus"));
    await settle();
    expect(looks).toHaveBeenCalledTimes(1);
    // A minute later, offline: nothing is said, nothing was due.
    looks.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await vi.advanceTimersByTimeAsync(31_000);
    browser.window.dispatchEvent(new Event("focus"));
    await settle();
    expect(looks).toHaveBeenCalledTimes(2);
    expect(app.result().notice).toBeNull();
    expect(app.result().data?.collection?.discogs_username).toBe("alice-records");
    app.unmount();
  });

  it("looks when Next shows the page again, which no focus event says", async () => {
    env.account.state = ownCollection();
    const app = open();
    await settle();
    // The brand link, a while on the landing page, then Back.
    app.hide();
    env.account.state = replacedElsewhere();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    app.show();
    await settle();
    expect(app.result().data?.collection?.discogs_username).toBe("aorihuelam");
    app.unmount();
  });
});
