import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installBrowser, json } from "@/test/browser-env";
import { renderHook } from "@/test/hook-runtime";
import type { RemoteState, CollectionRow, JobRow } from "@/lib/store/remote";
import { demoConfig, type StoredRecord } from "@/lib/shelf/model";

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
  ensureLocationRemote: vi.fn(),
  setRecordLocationRemote: vi.fn(async () => {}),
}));

const remote = await import("@/lib/store/remote");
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
