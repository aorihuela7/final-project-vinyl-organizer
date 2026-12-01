"use client";

/**
 * The app's state machine. Without an account everything lives in this
 * browser (the demo); signed in, it lives in Supabase. Both use the same
 * layout algorithm and the same shapes, so the screens don't care which.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO, ZERO_START, isZeroStart } from "@/lib/config";
import { FRESHNESS_CHECK_MS, REFRESH_AFTER_MS, createAutoRetry, isStale, loweredSyncTime, oldestFetch } from "@/lib/freshness";
import { knownSignedOut } from "@/lib/auth-hint";
import { useClerkFailed } from "../use-clerk-failed";
import { NO_NOTICES, noticeSlots, type NoticeAction, type NoticeSlots } from "@/lib/notice-queue";
import { needsRelayout, newSince, placeNewRecords, placeNewRecordsOnce, type WorkedOut } from "@/lib/shelf/place-new";
import { addedNotice, pushedOffNamed, summarizeInsert } from "@/lib/shelf/insert-summary";
import { msg, type Msg } from "@/i18n/core";
import { ApiError, apiError, errorReason, importFailure, replacementFailure, retryDelay } from "@/lib/errors";
import { unlessGoneTwice } from "@/lib/discogs/gone";
import { useI18n } from "@/i18n/client";
import type { RecordInput } from "@/lib/discogs/map";
import { insertRecord, restrictToSection, sectionsOf, SHELF_MEDIA, type Move, type Placement, type ShelfMedia } from "@/lib/layout";
import { LOCAL_KEY, clearLocal, loadLocal, loadLocalWithMigration, saveLocal, type LocalSnapshot } from "@/lib/store/local";
import {
  PENDING_PARAM,
  claimPendingImport,
  clearPendingImport,
  dropPendingImportBefore,
  peekPendingImport,
  pendingImportUrl,
  setPendingImport,
} from "@/lib/local/pending";
import {
  addRecordRemote,
  applyPlacementsRemote,
  ensureLocationRemote,
  lowerSyncedAtRemote,
  setRecordLocationRemote,
  loadRemote,
  loadSyncState,
  saveSetupRemote,
  type CollectionRow,
  type JobRow,
  type LayoutEvent,
} from "@/lib/store/remote";
import { replacesCollection } from "@/lib/import/replace";
import { planSync, resumable, sameCollection, syncInput, type StartInput } from "@/lib/import/sync";
import { createActivity } from "@/lib/activity";
import { createOnScreen } from "@/lib/on-screen";
import type { CollectionKind } from "@/lib/import/confirm";
import { ConnectionLost, SESSION_RETRIES, onStepFailure } from "@/lib/import/retry";
import { localizeShelfNames, placeSuggestionOf, samePlaceName } from "@/lib/shelf/localize";
import { recomputeLocal, recomputeRemote, restoredPlacement, saveShelves, shelfKeys, undoLocal, undoMoves, type MapUndo, type RecomputePlan, type RestoredMap } from "@/lib/shelf/recompute";
import { undoAddMoves } from "@/lib/shelf/undo-add";
import {
  buildViews,
  computeInitial,
  demoConfig,
  groupOf,
  withoutOtherFormats,
  withoutBrandNames,
  misplacedRecords,
  sizeOf,
  placementByPosition,
  relayoutMoves,
  toLayoutRecord,
  toSortSettings,
  type MediaView,
  type ShelfConfig,
  type StoredRecord,
  type TempLocation,
} from "@/lib/shelf/model";
import { useSupabase } from "@/lib/supabase/browser";

export type AppData = {
  records: StoredRecord[];
  config: ShelfConfig | null;
  placement: Placement;
  collection: CollectionRow | null;
  /** Local demo only: when its records were fetched from Discogs. */
  fetchedAt: string | null;
  /** Temporary locations (records taken out carry temp_location_id). */
  locations?: TempLocation[];
};

export type Status =
  | { kind: "loading"; message: Msg }
  | { kind: "onboarding"; error?: Msg; username?: string }
  /**
   * scratch: starting from scratch (an import behind the scenes that the screen never calls one).
   * lost: the connection dropped for good; the job is saved and goes on with "Try again" or once back online.
   */
  | { kind: "importing"; job: JobRow | null; message: Msg; scratch?: boolean; lost?: boolean }
  /** Another collection was asked for (from the landing page) while the user has one: confirm before replacing it. */
  | { kind: "confirmReplace"; target: ReplaceTarget; count: number; current: CollectionKind }
  | { kind: "ready" }
  /** retry "demo": "Try again" loads the demo again (the address no longer asks for it). */
  | { kind: "error"; message: Msg; retry?: "demo" };

/**
 * The map as it was before a recompute, and the moves the recompute made, so "Undo" can put it back (this
 * session only). `owner` is the account it was made for ("remote:<user id>"), or "local" for the browser demo:
 * an Undo never touches anyone else's shelves.
 */
export type LayoutUndo = MapUndo & { owner: string | null };

/**
 * undo: a record just added, and the moves its insertion made, so "Undo" can put everything back.
 * undoLayout: the map before a recompute ("Map updated"), for its "Undo".
 * demoReady: the browser demo just loaded; it's shown inside the demo's banner, not as a strip of its own.
 * also: a second thing the same update has to say, under the first (records added by hand gone from Discogs): one
 * notice waits at most, so two notices would drop one.
 * releaseId: the release of the record the message names by title, for the "Data provided by Discogs" next to it.
 */
export type Notice = {
  tone: "info" | "success" | "warning";
  msg: Msg;
  releaseId?: number;
  moves?: Move[];
  undo?: { recordId: string; moves: Move[] };
  undoLayout?: LayoutUndo;
  demoReady?: boolean;
  also?: Msg;
};

export type MapPreview = {
  config: ShelfConfig;
  changed: number;
  placed: number;
  /** Records that don't fit for lack of room (more capacity or compartments would help). */
  leftover: number;
  /**
   * Records with no shelf of their kind, per format group: none for their
   * format, or, when every shelf of it has a section (`sections`), none for
   * the records outside them.
   */
  unshelved: Array<{ media: ShelfMedia; count: number; sections: string[] }>;
  notPlaced: number;
  hasMap: boolean;
  slackReduced: boolean;
};

export type InsertPreview = {
  record: StoredRecord;
  media: ShelfMedia | null;
  target: string | null;
  moves: Move[];
  movedCount: number;
  overflow: string[];
  placement: Placement;
};

/** Calls one of the app's API routes. A failure throws an ApiError with the route's code; no connection throws fetch's TypeError. */
async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Resolves once what was just rendered is on screen: after the next frame is
 * painted. A hidden tab paints no frames, so it doesn't wait for one longer
 * than a quarter of a second.
 */
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") return void setTimeout(resolve, 0);
    const fallback = setTimeout(resolve, 250);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });
}

/** How long saving the shelves may take before it's given up (a phone losing signal mid-save). */
const SAVE_TIMEOUT_MS = 20_000;

/** Drops a parameter from the address once it's been answered (?start=demo, ?pending=…), so a reload doesn't ask again. */
function dropParam(name: string) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(name)) return;
  url.searchParams.delete(name);
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/** The nonce a sign-up's redirect brought back (?pending=…), dropped from the address once read. */
function takePendingParam(): string | null {
  if (typeof window === "undefined") return null;
  const nonce = new URL(window.location.href).searchParams.get(PENDING_PARAM);
  dropParam(PENDING_PARAM);
  return nonce;
}

/** The browser demo as this browser has it saved, as text (to tell whether another tab saved it since). */
function savedDemoText(): string | null {
  try {
    return localStorage.getItem(LOCAL_KEY);
  } catch {
    return null;
  }
}

/** Stands for the demo where a username is expected (no Discogs username has parentheses). */
const DEMO_KEY = "(demo)";

const replacedNotice = (username: string): Notice => ({
  tone: "success",
  msg: username === DEMO_KEY ? msg("notices.replacedDemo") : isZeroStart(username) ? msg("notices.replacedZero") : msg("notices.replaced", { username }),
});

/** What would replace the collection the user has, waiting for them to confirm. */
export type ReplaceTarget = { source: "demo" } | { source: "discogs"; username: string };

/** A target as the collection it would become (to compare with the one they have). */
const asCollection = (target: ReplaceTarget) =>
  target.source === "demo" ? { source: "demo", discogs_username: DEMO.username } : { source: "discogs", discogs_username: target.username };

/** Where a saved collection comes from, for the replacement question. */
const kindOf = (collection: CollectionRow | null): CollectionKind =>
  !collection || collection.source === "demo" ? "demo" : isZeroStart(collection.discogs_username) ? "zero" : "discogs";

/** Something on screen to lose: records, or shelves (an empty collection started from scratch can have a map). */
const hasContent = (d: AppData | null | undefined) => !!d && (d.records.length > 0 || !!d.config);

// "Start from zero" is an import of an empty Discogs collection behind the
// scenes: its username and its Discogs errors never reach the screen.

/** Why an import failed, as the user sees it (from the job's code). */
function importError(job: Pick<JobRow, "source" | "discogs_username">, error: string | null | undefined): Msg {
  if (job.source === "demo") return msg("notices.demoFailed");
  if (isZeroStart(job.discogs_username)) return msg("notices.zeroFailed");
  return importFailure(error, job.discogs_username) ?? msg("notices.importFailed");
}

/** How an import is followed: quietly behind the shelf (a sync), and whether it replaces the collection on screen. */
type FollowOptions = { background: boolean; replacing: boolean };

/** Refreshes the Clerk session token, which also renews the cookie the API routes read. */
async function refreshSession(clerk: { session?: { getToken: (options?: { skipCache?: boolean }) => Promise<string | null> } | null } | null) {
  await clerk?.session?.getToken({ skipCache: true }).catch(() => null);
  await sleep(500);
}

/**
 * Starts an import (`sync`: a background update, which the server refuses once the account's collection is
 * another one). Right after signing up the server may not see the session yet: refresh it and ask again.
 */
async function startJob(input: StartInput & { sync?: boolean }, clerk: Parameters<typeof refreshSession>[0]): Promise<JobRow> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await api<{ job: JobRow }>("/api/import/start", input)).job;
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401) || attempt >= SESSION_RETRIES) throw err;
      await refreshSession(clerk);
    }
  }
}

/** The signed-out hint is read once per render; nothing to subscribe to (it only matters until Clerk loads). */
const noSubscription = () => () => {};

/** Waits `ms`, or less if the browser comes back online first. */
function waitOrOnline(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done);
  });
}

/** The username to put back in the field after a failed import. */
const retryUsername = (username: string | undefined): string | undefined => (isZeroStart(username) ? undefined : username);

/** A background update from Discogs that failed, and why. */
const syncFailedNotice = (username: string | undefined, reason: Msg): Notice => ({
  tone: "warning",
  msg: msg("notices.syncFailed", { message: isZeroStart(username) ? msg("notices.discogsDown") : reason }),
});

/** Why a job failed, from its code (a sync: Discogs is the likely cause). */
const jobFailure = (username: string, error: string | null | undefined): Msg => importFailure(error, username) ?? msg("notices.discogsDown");

/** What to tell the user about an error (never its own text, which goes to the console). */
function errorMsg(err: unknown, fallback: Msg, offline?: Msg): Msg {
  console.error(err);
  return errorReason(err, fallback, offline);
}

/** How long the demo keeps trying on its own while the server is busy (a fair's crowd, Discogs having a moment). */
const DEMO_RETRY_FOR_MS = 2 * 60 * 1000;

/** Thrown inside afterImport when the user saved something after it read the account: it reads again. */
const SAVED_MEANWHILE = new Error("The user saved meanwhile.");
/** Thrown inside afterImport when the page was left (and kept hidden) after it read the account: it reads again, uncounted. */
const LEFT_MEANWHILE = new Error("The page was left meanwhile.");
/** Thrown inside afterImport when another account, or the browser demo, took over the tab: it stops. */
const TAKEN_OVER = new Error("Another account took over the tab.");
/** How many times afterImport starts over after a save of the user's; then the next sync places what's new. */
const AFTER_IMPORT_TRIES = 3;

/** The browser demo as saved, as the screens get it. */
function fromSnapshot(snapshot: LocalSnapshot, cubeShelfName: string): AppData {
  return {
    records: withoutOtherFormats(snapshot.records),
    config: withoutBrandNames(snapshot.config, cubeShelfName),
    placement: new Map(snapshot.placement),
    collection: null,
    fetchedAt: snapshot.fetchedAt,
    locations: snapshot.locations ?? [],
  };
}

function demoRecords(payload: { records: RecordInput[] }): StoredRecord[] {
  return withoutOtherFormats(payload.records.map((r) => ({ ...r, id: `d${r.discogs_instance_id}`, origin: "import" as const })));
}

/**
 * Takes off the map any record whose compartment belongs to another format
 * group (a re-sync can turn an "LP" into a 7″ single once every format is
 * read). It goes back in through insertion in its own group, if that group has shelves.
 */
async function removeMisplaced(client: SupabaseClient, data: AppData): Promise<{ data: AppData; removed: string[] }> {
  if (!data.config) return { data, removed: [] };
  const misplaced = misplacedRecords(data.records, data.config, data.placement);
  if (misplaced.length === 0) return { data, removed: [] };
  const placement: Placement = new Map(data.placement);
  const moves: Move[] = misplaced.map((id) => ({ recordId: id, from: data.placement.get(id) ?? null, to: null }));
  for (const id of misplaced) placement.delete(id);
  await applyPlacementsRemote(client, placement, moves, { kind: "format_split", moves, movedCount: moves.length });
  return { data: { ...data, placement }, removed: misplaced };
}

export function useShelfApp(startParam: string | null) {
  const { isLoaded, isSignedIn, userId } = useAuth();
  // ?start=demo asks for the demo once: read when the app opens and dropped from the address right away, so a
  // reload (pull to refresh, "Try again") never asks again, and answered by the first boot that reads it (the
  // browser demo, or the question in an account), so signing in afterwards doesn't ask about the demo again.
  const startRequest = useRef(startParam === "demo" ? ("demo" as const) : null);
  useEffect(() => {
    dropParam("start");
  }, []);
  const { t, locale } = useI18n();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  /** Shelf names for the demo, in the language at the moment they're created. */
  const demoNames = useCallback(() => ({ living: tRef.current("demo.living"), studio: tRef.current("demo.studio"), singles: tRef.current("demo.singles") }), []);
  const clerk = useClerk();
  // For actions started from an older render: refreshing the session token mid-import.
  const clerkRef = useRef(clerk);
  useEffect(() => {
    clerkRef.current = clerk;
  }, [clerk]);
  const supabase = useSupabase();
  const [data, setData] = useState<AppData | null>(null);
  useEffect(() => {
    latestData.current = data;
  }, [data]);
  const [status, setStatus] = useState<Status>({ kind: "loading", message: msg("app.loadingShelf") });
  const [syncJob, setSyncJob] = useState<JobRow | null>(null);
  // An import step failed and is being tried again (shown on the progress screen or in the sync banner).
  const [connection, setConnection] = useState<"ok" | "retrying">("ok");
  // An import whose connection dropped for good: "Try again", or coming back online, picks it up.
  const lostJob = useRef<{ client: SupabaseClient; job: JobRow; options: FollowOptions } | null>(null);
  // Records added by hand a sync's steps deleted because Discogs said twice their release is gone, per job: the owner
  // is told once the sync is done (kept across a dropped connection, since the job goes on).
  const removedByJob = useRef(new Map<string, number>());
  // One notice on screen; a background sync's result waits behind one with Undo or moves.
  // setNotice(n) shows n now; setNotice({ background: n }) waits if needed; setNotice({ dismiss: true }) shows the next.
  const [notices, setNotice] = useReducer(noticeSlots as (s: NoticeSlots<Notice>, a: NoticeAction<Notice>) => NoticeSlots<Notice>, NO_NOTICES);
  const notice = notices.current;
  const [busy, setBusy] = useState(false);
  const started = useRef<string | null>(null);
  // Next keeps this page alive but hidden once the user leaves it (the brand link, Back), and shows it again when they
  // come back: its effects are cleaned up and run again, its state stays. Work started here (the demo loading, an
  // import's steps, a save's answer) waits at its next step while the page is hidden, and goes on once it's shown,
  // after the boot has seen who's signed in now. A page Next drops for good is never shown again: nothing goes on
  // there, so a new page is the only one following an import.
  const [onScreen] = useState(createOnScreen);
  // Bumped whenever another account, or the browser demo, takes over this tab (a new boot): imports, syncs, and
  // the demo's tries started before stop touching the screen, so nothing of the previous account shows up here.
  const generation = useRef(0);
  /** Nobody else took this tab over since work started in generation `gen` (right after stillCurrent, or before any wait). */
  const isCurrent = useCallback((gen: number) => generation.current === gen, []);
  /** Work started in generation `gen` may change the screen: once the page is on screen (it waits while hidden), nobody else took the tab over. */
  const stillCurrent = useCallback(
    async (gen: number) => {
      await onScreen.whenShown();
      return generation.current === gen;
    },
    [onScreen],
  );
  /**
   * What `read` gets from the account, for work started in generation `gen`, read again when the page was left
   * meanwhile (by the time it's shown again, what was read may be old). Null once the tab changed hands.
   */
  const readFresh = useCallback(
    async <T>(gen: number, read: () => Promise<T>): Promise<T | null> => {
      for (;;) {
        const hides = onScreen.hides;
        const value = await read();
        if (!(await stillCurrent(gen))) return null;
        if (onScreen.hides === hides) return value;
      }
    },
    [onScreen, stillCurrent],
  );
  // The user's saves in progress (Generate map, Undo, adding, taking out…): no sync starts next to one, and a
  // sync never writes or shows what it read before one landed.
  const [saves] = useState(createActivity);
  // Background syncs being started or followed: one at a time, counted at once (a focus event can come before
  // React has rendered the sync that just started).
  const [syncs] = useState(createActivity);
  // After a background update fails (or ends with data still over six hours old), the next one this tab starts
  // by itself waits: 1, 2, 4… minutes, at most half an hour. Never stuck, never asking a busy Discogs again and again.
  const [autoRetry] = useState(createAutoRetry);
  /** A save starts: busy on screen, and no sync starts next to it, nor shows what it read before it. */
  const beginSave = useCallback(() => {
    saves.begin();
    setBusy(true);
  }, [saves]);
  /** A save ended (still busy while another one runs). */
  const endSave = useCallback(() => {
    saves.end();
    setBusy(saves.busy);
  }, [saves]);
  // The latest data, for actions started from an older render (Undo on a notice).
  const latestData = useRef<AppData | null>(null);
  // A replacement waiting for the user's answer, with the shelf to go back to if they keep it.
  const pendingReplace = useRef<{ target: ReplaceTarget; next: AppData; local: boolean } | null>(null);
  // Known to be signed out (Clerk's cookie says so): the browser demo starts at once, without waiting for Clerk.
  const signedOutHint = useSyncExternalStore(noSubscription, () => knownSignedOut(document.cookie), () => false);
  // Clerk didn't load (blocked by a filter, an outage): after a few seconds the demo runs without it.
  const clerkFailed = useClerkFailed();
  // If Clerk later says someone is signed in, the app switches to their account (the remote boot).
  const mode: "local" | "remote" | null = isLoaded ? (isSignedIn ? "remote" : "local") : signedOutHint || clerkFailed ? "local" : null;
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // On screen from here (the first time, and each time Next shows the kept page again) until the cleanup (leaving it).
  useEffect(() => {
    onScreen.show();
    return () => onScreen.hide();
  }, [onScreen]);

  // ------------------------------------------------------------ local (demo)
  /** Saves the browser demo; false (with a warning on screen) when this browser couldn't. */
  const persistLocal = useCallback((next: AppData, event?: { kind: string; movedCount: number }): boolean => {
    const previous = loadLocal();
    const snapshot: LocalSnapshot = {
      version: 2,
      records: next.records,
      fetchedAt: next.fetchedAt ?? new Date().toISOString(),
      config: next.config ?? demoConfig(next.records, demoNames()),
      placement: [...next.placement],
      events: [...(previous?.events ?? []), ...(event ? [{ ...event, at: new Date().toISOString() }] : [])].slice(-50),
      locations: next.locations ?? previous?.locations ?? [],
    };
    if (saveLocal(snapshot)) return true;
    setNotice({ tone: "warning", msg: msg("notices.localSaveFailed") });
    return false;
  }, [demoNames]);

  const startLocalDemo = useCallback(async () => {
    // Picking the demo: a collection asked for before a sign-up that was closed isn't wanted anymore.
    clearPendingImport();
    const gen = generation.current;
    // The two minutes of tries count only while the page is on screen.
    let giveUpAt = Date.now() + DEMO_RETRY_FOR_MS;
    // Still wanted: nobody signed in meanwhile (Clerk said so late, or from the header), whose account now owns
    // the screen. Checked after every wait, once the page is on screen (a visitor who left while it loaded finds it
    // when they come back), so a busy demo never puts its spinner or its error over their shelf.
    const wanted = async () => {
      const left = Date.now();
      await onScreen.whenShown();
      giveUpAt += Date.now() - left;
      return isCurrent(gen) && modeRef.current === "local";
    };
    setStatus({ kind: "loading", message: msg("app.loadingDemo") });
    for (let tries = 0; ; tries++) {
      try {
        const payload = await api<{ records: RecordInput[]; fetchedAt: string }>("/api/demo");
        const records = demoRecords(payload);
        const config = demoConfig(records, demoNames());
        const { byPosition, layout } = computeInitial(records, config);
        if (!(await wanted())) return;
        const next: AppData = { records, config, placement: byPosition, collection: null, fetchedAt: payload.fetchedAt };
        const saved = persistLocal(next, { kind: "initial", movedCount: byPosition.size });
        setData(next);
        setStatus({ kind: "ready" });
        // Not saved: the warning that it resets when the visitor leaves stays, instead of "Demo ready".
        if (!saved) return;
        setNotice({
          tone: "success",
          msg: msg(layout.groups.single.sortedIds.length > 0 ? "notices.demoReadySingles" : "notices.demoReady", {
            lps: layout.groups.lp.sortedIds.length,
            singles: layout.groups.single.sortedIds.length,
            cds: layout.groups.cd.sortedIds.length,
          }),
          demoReady: true,
        });
        return;
      } catch (err) {
        if (!(await wanted())) return;
        // Busy (many people at once, or Discogs having a moment): say so and try again on its own, waiting longer
        // each time (5, 10, then 20 seconds), or as long as the server says when that's longer.
        const backoff = Math.min(20_000, 5000 * 2 ** tries);
        const wait = Math.max(backoff, retryDelay(err, backoff, 2000, 20_000));
        if (err instanceof ApiError && (err.status === 429 || err.status >= 500) && Date.now() + wait < giveUpAt) {
          setStatus({ kind: "loading", message: msg("errors.demoBusy") });
          await sleep(wait);
          if (!(await wanted())) return;
          continue;
        }
        setStatus({ kind: "error", message: errorMsg(err, msg("notices.demoFailed")), retry: "demo" });
        return;
      }
    }
  }, [persistLocal, demoNames, isCurrent, onScreen]);

  /**
   * Re-fetches the demo when the browser copy is older than 6 hours, keeping the shelves. Records added by hand
   * stay, and their Discogs data is refreshed too (those refreshed over an hour ago), one at a time and oldest first:
   * a visitor may fetch only so many releases a minute, so once that's refused, or Discogs is busy, the rest wait for
   * the next refresh. The copy counts as old as the oldest record it keeps, so that refresh comes in time. One whose
   * release Discogs says twice is gone leaves, and the visitor is told how many did.
   */
  const refreshLocalDemo = useCallback(
    async (snapshot: LocalSnapshot) => {
      const gen = generation.current;
      const wanted = async () => (await stillCurrent(gen)) && modeRef.current === "local";
      syncs.begin();
      setSyncJob({ id: "local", status: "running" } as JobRow);
      try {
        const payload = await api<{ records: RecordInput[]; fetchedAt: string }>("/api/demo");
        const refreshed = new Map<string, StoredRecord>();
        const gone = new Set<string>();
        const fetchedOf = (r: StoredRecord) => Date.parse(r.synced_at ?? snapshot.fetchedAt) || 0;
        const due = Date.now() - REFRESH_AFTER_MS;
        const added = snapshot.records.filter((r) => r.origin === "added" && fetchedOf(r) < due).sort((a, b) => fetchedOf(a) - fetchedOf(b));
        for (const r of added) {
          if (!(await wanted())) return;
          try {
            const { record, fetchedAt } = await unlessGoneTwice(
              () => api<{ record: RecordInput; fetchedAt?: string }>(`/api/discogs/release?id=${r.discogs_release_id}`),
              (err) => err instanceof ApiError && err.code === "release_not_found",
            );
            refreshed.set(r.id, { ...record, id: r.id, origin: "added", synced_at: fetchedAt ?? new Date().toISOString() });
          } catch (err) {
            // Gone from Discogs (asked twice): its data can't be kept fresh, so it goes, as in an account. Too many in
            // a minute, or Discogs busy: the rest keep their copy until the next refresh. Anything else (this release
            // can't be served right now, no connection): this one keeps its copy, and the next ones are still tried.
            if (err instanceof ApiError && err.code === "release_not_found") gone.add(r.id);
            else if (err instanceof ApiError && (err.status === 429 || err.code === "discogs_busy")) break;
          }
        }
        if (!(await wanted())) return;
        // The user may have added, taken out, or regenerated while we fetched:
        // merge into what's saved now, not into the snapshot we started from.
        const latest = loadLocal() ?? snapshot;
        const addedNow = latest.records.filter((r) => r.origin === "added" && !gone.has(r.id)).map((r) => refreshed.get(r.id) ?? r);
        // Records taken out to a temporary location stay out after the refresh.
        const outside = new Map(latest.records.filter((r) => r.temp_location_id).map((r) => [r.id, r]));
        const fresh = withoutOtherFormats([...demoRecords(payload), ...addedNow]).map((r) => {
          const was = outside.get(r.id);
          return was ? { ...r, temp_location_id: was.temp_location_id, taken_out_at: was.taken_out_at } : r;
        });
        const ids = new Set(fresh.map((r) => r.id));
        const kept = new Map([...new Map(latest.placement)].filter(([id]) => ids.has(id)));
        const placed = placeNewRecords(fresh, latest.config, kept);
        // As fresh as the oldest Discogs data it keeps: the demo's, or a record added by hand left as it was.
        const fetchedAt = oldestFetch([payload.fetchedAt, ...addedNow.map((r) => r.synced_at)], latest.fetchedAt);
        const next: AppData = {
          records: fresh,
          config: latest.config,
          placement: placed.placement,
          collection: null,
          fetchedAt,
          locations: latest.locations ?? [],
        };
        const saved = persistLocal(next, placed.moves.length ? { kind: "insert", movedCount: placed.moves.length } : undefined);
        setData(next);
        // Said once the shelf shows without them; not over the warning that this browser couldn't save the demo.
        const left = latest.records.filter((r) => r.origin === "added" && gone.has(r.id)).length;
        if (saved && left > 0) setNotice({ background: { tone: "warning", msg: msg("notices.addedGone", { count: left }) } });
        // Some of it still over six hours old: the next try waits, as after a failure.
        if (isStale(fetchedAt)) autoRetry.failed();
        else autoRetry.reset();
      } catch {
        // Keep showing the old copy; the next check tries again, after a wait.
        if (await stillCurrent(gen)) autoRetry.failed();
      } finally {
        syncs.end();
        // Only its own marker: a sync of an account that signed in meanwhile may be running.
        setSyncJob((j) => (j?.id === "local" ? null : j));
      }
    },
    [persistLocal, stillCurrent, syncs, autoRetry],
  );

  // ------------------------------------------------------------ remote
  const reloadRemote = useCallback(async (client: SupabaseClient) => {
    const state = await loadRemote(client);
    const next: AppData = {
      records: state.records,
      config: state.config,
      placement: state.placement,
      collection: state.collection,
      fetchedAt: null,
      locations: state.locations,
    };
    return { state, next };
  }, []);

  /**
   * Asks for the job's next page until it's done. A dropped connection or a
   * server hiccup is tried again (the job is safe in the database); when every
   * try fails, it throws ConnectionLost with the job as it was last seen. It
   * waits while the page is hidden (no step is asked for then), and stops
   * quietly once another account takes over the tab (generation `gen`).
   */
  const runJob = useCallback(
    async (job: JobRow, background: boolean, gen: number): Promise<JobRow> => {
      let current = job;
      let failures = 0;
      while ((await stillCurrent(gen)) && (current.status === "queued" || current.status === "running")) {
        let step: { job: JobRow; retryAfterMs?: number; removed?: number };
        try {
          step = await api<{ job: JobRow; retryAfterMs?: number; removed?: number }>("/api/import/step", { jobId: current.id });
        } catch (err) {
          if (!(await stillCurrent(gen))) break;
          const next = onStepFailure(err, failures, navigator.onLine !== false);
          if (next.action === "fail") throw err;
          if (next.action === "lost") throw new ConnectionLost(current, err);
          if (next.action === "wait") {
            // Too fast: wait and try the same step again.
            await sleep(next.ms);
            continue;
          }
          if (next.action === "refresh") {
            // The server saw no session (its cookie a moment late, or expired in a background tab): refresh it and ask again.
            failures++;
            await refreshSession(clerkRef.current);
            continue;
          }
          setConnection("retrying");
          if (next.action === "retry") failures++;
          // Offline: wait for the connection (it doesn't use up a try), checking again every minute.
          await waitOrOnline(next.action === "offline" ? 60_000 : next.ms);
          continue;
        }
        failures = 0;
        current = step.job;
        if (step.removed) removedByJob.current.set(current.id, (removedByJob.current.get(current.id) ?? 0) + step.removed);
        if (!(await stillCurrent(gen))) break;
        setConnection("ok");
        if (background) setSyncJob(current);
        else {
          const scratch = isZeroStart(current.discogs_username);
          setStatus({ kind: "importing", job: current, message: msg(scratch ? "importing.scratch" : "importing.importing"), scratch });
        }
        if (step.retryAfterMs) await sleep(step.retryAfterMs);
      }
      return current;
    },
    [stillCurrent],
  );

  /**
   * After an import: save a local demo into the account, build the demo
   * shelves, or place new records. After a background sync (`sync`), only the
   * records it brought count as new, and its notices wait behind one with Undo or moves.
   * `sync.removed`: records added by hand it took off because Discogs no longer has their release, said with what
   * else it has to say (or on its own).
   *
   * A save the user makes meanwhile (Generate map pressed as a sync ends) goes
   * first: what was read before it is never written back nor shown. This waits
   * for it, reads the account again, and starts over (a few times at most;
   * after that the next sync, or the next visit, places what's new). Nothing
   * is written while the page is hidden, and leaving it meanwhile also reads
   * the account again (that doesn't count as a try). Resolves with what it
   * showed, if it got to show it. `known`: where the boot found records to
   * place, worked out on the account as it read it.
   */
  const afterImport = useCallback(
    async (client: SupabaseClient, sync?: { before: ReadonlySet<string>; removed?: number }, gen = generation.current, known?: WorkedOut): Promise<AppData | undefined> => {
      // Said once: under the sync's other notice if it has one, or on its own once the shelf shows without them.
      let gone: Msg | null = sync?.removed ? msg("notices.addedGone", { count: sync.removed }) : null;
      const show = (n: Notice) => setNotice(sync ? { background: n } : n);
      const notify = (n: Notice) => {
        show(gone ? { ...n, also: gone } : n);
        gone = null;
      };
      const tellGone = () => {
        if (gone) show({ tone: "warning", msg: gone });
        gone = null;
      };
      for (let attempt = 1; ; ) {
        // After any save of the user's (one answered while the page is hidden waits for the page too, so this does).
        while (saves.busy) {
          await sleep(200);
          await onScreen.whenShown();
        }
        if (!(await stillCurrent(gen))) return;
        const mark = saves.mark();
        let hides = onScreen.hides;
        /** Before each write: the page is on screen (it waits while hidden), and nobody else took the tab over. */
        const current = async () => {
          if (!(await stillCurrent(gen))) throw TAKEN_OVER;
        };
        /** Before writing or showing what was read: that, and since the account was read, the page wasn't left and nothing was saved here. */
        const unchanged = async () => {
          await current();
          if (onScreen.hides !== hides) throw LEFT_MEANWHILE;
          if (!saves.quietSince(mark)) throw SAVED_MEANWHILE;
        };
        try {
          const read = await readFresh(gen, () => reloadRemote(client));
          if (!read) return;
          hides = onScreen.hides;
          let { state, next } = read;
          let local = loadLocal();
          if (local && state.collection && state.collection.source !== "demo") {
            // They imported their own collection instead of saving the browser demo.
            clearLocal();
            local = null;
          }

          if (local && state.collection?.source === "demo" && !state.config) {
            // The visitor built something in the demo before signing up: keep it. (This never starts over halfway:
            // its records added by hand would be saved twice. Each write still waits while the page is hidden.)
            const byInstance = new Map(state.records.map((r) => [`d${r.discogs_instance_id}`, r.id]));
            const byPosition = new Map<string, string>();
            for (const [localId, position] of local.placement) {
              const remoteId = byInstance.get(localId);
              if (remoteId) byPosition.set(remoteId, position);
            }
            // Records added by hand in the demo aren't in the Discogs collection: insert them first, each with the
            // time its data came from Discogs. The collection is as fresh as the oldest of them, so its next sync
            // comes in time to refresh them.
            const localPositions = new Map(local.placement);
            const localAdded = userId ? local.records.filter((x) => x.origin === "added") : [];
            for (const r of localAdded) {
              // Only the Discogs fields go to the database: not the demo's local temporary location.
              const { id: localId, origin: _origin, synced_at: syncedAt, temp_location_id: _loc, taken_out_at: _out, ...input } = r;
              void [_origin, _loc, _out];
              await current();
              const stored = await addRecordRemote(client, userId!, { ...input, size_inches: sizeOf(r), format_group: groupOf(r) }, syncedAt ?? local.fetchedAt);
              const position = localPositions.get(localId);
              if (position) byPosition.set(stored.id, position);
            }
            if (localAdded.length > 0 && state.collection) {
              await current();
              await lowerSyncedAtRemote(client, state.collection.id, oldestFetch(localAdded.map((r) => r.synced_at), local.fetchedAt));
            }
            const config: ShelfConfig = {
              ...local.config,
              furniture: local.config.furniture.map((f) => ({ ...f, compartments: f.compartments.map((c) => ({ ...c, id: undefined })) })),
            };
            await current();
            await saveSetupRemote(client, config, byPosition, { kind: "initial", moves: [], movedCount: byPosition.size });
            clearLocal();
            ({ state, next } = await reloadRemote(client));
            await current();
            setNotice({ tone: "success", msg: msg("notices.demoSaved") });
          } else if (!state.config && state.collection?.source === "demo") {
            await unchanged();
            const config = demoConfig(state.records, demoNames());
            const { byPosition } = computeInitial(state.records, config);
            await saveSetupRemote(client, config, byPosition, { kind: "initial", moves: [], movedCount: byPosition.size });
            ({ state, next } = await reloadRemote(client));
          } else if (state.config && needsRelayout(next.records, state.config, next.placement)) {
            // Mostly new records (e.g. switching from the demo to your own collection): lay the shelf out again.
            await unchanged();
            const { byPosition } = computeInitial(state.records, state.config);
            const config: ShelfConfig = {
              ...state.config,
              furniture: state.config.furniture.map((f) => ({ ...f, compartments: f.compartments.map((c) => ({ ...c, id: undefined })) })),
            };
            await saveSetupRemote(client, config, byPosition, { kind: "relayout", moves: [], movedCount: byPosition.size });
            ({ state, next } = await reloadRemote(client));
            notify({ tone: "info", msg: msg("notices.relaidOut") });
          } else if (state.config) {
            await unchanged();
            const fixed = await removeMisplaced(client, next);
            next = fixed.data;
            // Every record off the map that fits goes in: new ones, records taken off a shelf of the wrong format,
            // and any an earlier sync never got to place (its tab closed first, or saving failed). After a sync, only
            // what it brought (and records taken off a shelf of the wrong format) is announced when it doesn't fit: a
            // record already off the shelf for lack of room isn't announced again.
            const announced = sync ? new Set([...newSince(next.records, sync.before), ...fixed.removed]) : null;
            // Not worked out twice: what the boot found is used again when the account read now is the same.
            const placed = placeNewRecordsOnce(next.records, state.config, next.placement, known);
            const skipped = announced ? placed.skippedIds.filter((id) => announced.has(id)).length : placed.skipped;
            let saved = placed.moves.length > 0;
            if (saved) {
              await unchanged();
              try {
                await applyPlacementsRemote(client, placed.placement, placed.moves, { kind: "insert", moves: placed.moves, movedCount: placed.moves.length });
              } catch (err) {
                saved = false;
                console.error(err);
                if (saves.quietSince(mark)) notify({ tone: "warning", msg: msg("notices.placeFailed") });
              }
            }
            if (saved) {
              next = { ...next, placement: placed.placement };
              notify({
                tone: "info",
                msg: msg("notices.newPlaced", { count: placed.placed, moves: msg("notices.moves", { count: placed.moves.length }) }),
                moves: placed.moves,
              });
            } else if (skipped > 0) {
              notify({ tone: "warning", msg: msg("notices.newSkipped", { count: skipped }) });
            }
          }
          await unchanged();
          setData(next);
          setStatus({ kind: "ready" });
          tellGone();
          return next;
        } catch (err) {
          if (err === TAKEN_OVER) return;
          // The page was left after the account was read: read it again, now that it's on screen.
          if (err === LEFT_MEANWHILE) continue;
          if (err !== SAVED_MEANWHILE) throw err;
          if (attempt >= AFTER_IMPORT_TRIES) {
            // Saved again and again meanwhile: what's on screen is the user's latest save; the next sync places what's new.
            if (!sync && isCurrent(gen)) setStatus({ kind: "ready" });
            if (isCurrent(gen)) tellGone();
            return;
          }
          attempt++;
        }
      }
    },
    [reloadRemote, userId, demoNames, saves, isCurrent, stillCurrent, readFresh, onScreen],
  );

  /** A replacement failed: nothing changed, so go back to the current collection and say why. */
  const failReplacement = useCallback((username: string, message: Msg) => {
    setStatus({ kind: "ready" });
    setNotice({
      tone: "warning",
      msg:
        username === DEMO_KEY
          ? msg("notices.replaceDemoFailed")
          : isZeroStart(username)
            ? msg("notices.replaceZeroFailed")
            : replacementFailure(username, message),
    });
  }, []);

  /**
   * Follows an import job to its end, then does what comes after: the shelf, or why it failed. It stops
   * touching the screen once another account (or the browser demo) takes over the tab.
   */
  const followJob = useCallback(
    async (client: SupabaseClient, job: JobRow, options: FollowOptions, gen = generation.current) => {
      const { background, replacing } = options;
      const username = job.source === "demo" ? DEMO_KEY : job.discogs_username;
      if (background) {
        syncs.begin();
        if (isCurrent(gen)) setSyncJob(job);
      }
      try {
        let finished: JobRow;
        try {
          finished = await runJob(job, background, gen);
        } catch (err) {
          if (!(await stillCurrent(gen))) return;
          if (err instanceof ConnectionLost) {
            // Nothing is lost: the job is saved and goes on once back online (or on the next visit).
            console.error(err.reason);
            lostJob.current = { client, job: err.job as JobRow, options };
            if (background) {
              // Picked up again once back online, or by the open-tab check after its wait.
              autoRetry.failed();
              setNotice({ background: { tone: "warning", msg: msg("notices.syncPaused") } });
            } else setStatus((s) => (s.kind === "importing" ? { ...s, job: err.job as JobRow, lost: true } : s));
            return;
          }
          if (background) {
            autoRetry.failed();
            setNotice({ background: syncFailedNotice(username, errorMsg(err, msg("notices.discogsDown"))) });
          } else if (replacing) failReplacement(username, errorMsg(err, msg("notices.importFailed")));
          else setStatus({ kind: "onboarding", error: errorMsg(err, importError(job, null)), username: job.source === "discogs" ? retryUsername(job.discogs_username) : undefined });
          return;
        }
        if (!isCurrent(gen) || (finished.status !== "done" && finished.status !== "error")) return;
        if (finished.status === "error") {
          if (background) {
            // Retired by an import of another collection (asked for in another tab or on another device): that one is
            // what matters now, and the tab shows it once it's done. Nothing failed here, so nothing is said.
            if (finished.last_error !== "replaced") {
              autoRetry.failed();
              setNotice({ background: syncFailedNotice(username, jobFailure(username, finished.last_error)) });
            }
          } else if (replacing) failReplacement(username, importError(job, finished.last_error));
          else setStatus({ kind: "onboarding", error: importError(job, finished.last_error), username: job.source === "discogs" ? retryUsername(job.discogs_username) : undefined });
          return;
        }
        let shown: AppData | undefined;
        const removed = removedByJob.current.get(job.id) ?? 0;
        removedByJob.current.delete(job.id);
        try {
          // A sync: what's on screen now tells which records it brought.
          shown = await afterImport(client, background ? { before: new Set((latestData.current?.records ?? []).map((r) => r.id)), removed } : undefined, gen);
        } catch (err) {
          if (!(await stillCurrent(gen))) return;
          // The import finished on the server; only loading the result here failed.
          if (background) {
            autoRetry.failed();
            setNotice({ background: syncFailedNotice(username, errorMsg(err, msg("notices.loadFailed"))) });
          } else setStatus({ kind: "error", message: errorMsg(err, msg("notices.loadFailed")) });
          return;
        }
        // Done, but some Discogs data on screen is still over six hours old (Discogs refused part of the
        // update): the next try waits, as after a failure, instead of starting again at the next check.
        if (background && shown) {
          if (shown.collection && isStale(shown.collection.last_synced_at)) autoRetry.failed();
          else autoRetry.reset();
        }
        if (replacing && isCurrent(gen)) setNotice(replacedNotice(username));
      } finally {
        if (background) syncs.end();
        if (isCurrent(gen)) {
          setConnection("ok");
          // Only its own job: another sync may have started since.
          if (background) setSyncJob((j) => (j?.id === job.id ? null : j));
        }
      }
    },
    [afterImport, runJob, failReplacement, isCurrent, stillCurrent, syncs, autoRetry],
  );

  /**
   * Shows the account as the database has it now, quietly: its collection changed under this tab (replaced in
   * another tab or on another device, or synced there). Never over a save in progress (the next check tries
   * again). Notices about another collection's shelves go, Undo included: it would put them back over this one.
   */
  const showAccount = useCallback(
    async (client: SupabaseClient, gen: number) => {
      const mark = saves.mark();
      try {
        // Read again when the page was left meanwhile: it shows the account as it is once the page is on screen.
        const read = await readFresh(gen, () => reloadRemote(client));
        if (!read || !saves.quietSince(mark)) return;
        const { state, next } = read;
        if (!sameCollection(state.collection, latestData.current?.collection)) setNotice({ reset: true });
        if (!state.collection && !hasContent(next)) {
          // Nothing left (emptied elsewhere): the first screen.
          setData(null);
          setStatus({ kind: "onboarding" });
          return;
        }
        setData(next);
      } catch (err) {
        console.error(err);
      }
    },
    [reloadRemote, readFresh, saves],
  );

  /**
   * Starts an import and follows it. A background one is a sync of the collection the account has: the server
   * refuses it once that's another collection (replaced in another tab or on another device, or being
   * replaced), and then this tab quietly shows the account as it is now.
   */
  const startRemoteImport = useCallback(
    async (client: SupabaseClient, input: StartInput, background: boolean, replacing = false) => {
      const gen = generation.current;
      const username = input.source === "discogs" ? input.username : DEMO_KEY;
      const scratch = input.source === "discogs" && isZeroStart(input.username);
      // A new import takes over from one whose connection dropped.
      lostJob.current = null;
      if (!background)
        setStatus({ kind: "importing", job: null, message: msg(input.source === "demo" ? "importing.loadingDemo" : scratch ? "importing.scratch" : "importing.starting"), scratch });
      // A sync counts as one from its start to its end: none starts next to it meanwhile.
      if (background) syncs.begin();
      try {
        let job: JobRow;
        try {
          job = await startJob(background ? { ...input, sync: true } : input, clerkRef.current);
        } catch (err) {
          // It didn't even start: nothing changed.
          if (!(await stillCurrent(gen))) return;
          if (background && err instanceof ApiError && err.code === "collection_changed") {
            console.error(err);
            await showAccount(client, gen);
            return;
          }
          if (background) {
            autoRetry.failed();
            setNotice({ background: syncFailedNotice(username, errorMsg(err, msg("notices.discogsDown"))) });
          } else if (replacing) failReplacement(username, errorMsg(err, msg("notices.importFailed")));
          else
            setStatus({
              kind: "onboarding",
              error: errorMsg(err, input.source === "demo" ? msg("notices.demoFailed") : scratch ? msg("notices.zeroFailed") : msg("notices.importFailed")),
              username: input.source === "discogs" ? retryUsername(input.username) : undefined,
            });
          return;
        }
        // Started while another account took the tab over: theirs to follow, not this tab's (nor its "Updating…").
        if (!(await stillCurrent(gen))) return;
        await followJob(client, job, { background, replacing }, gen);
      } finally {
        if (background) syncs.end();
      }
    },
    [followJob, failReplacement, showAccount, stillCurrent, syncs, autoRetry],
  );

  /**
   * A background sync of what the account has now, never of what this tab kept in memory: another tab or device
   * may have replaced the collection since, and importing the old one would replace the new one (records added
   * by hand and shelves included). The account is shown first when it isn't what's on screen; its collection is
   * then updated when it's over six hours old, or always with "Update now" (`force`). `look`: only a look at the
   * account (the tab came back into view): it's shown quietly when it changed elsewhere, a sync starts only when the
   * account's collection is over six hours old and `mayStart` (no wait after a failed update), and a look that
   * can't read the account says nothing (nothing was due).
   */
  const syncAccount = useCallback(
    async (client: SupabaseClient, force: boolean, look?: { mayStart: boolean }) => {
      const gen = generation.current;
      syncs.begin();
      try {
        const account = await readFresh(gen, () => loadSyncState(client));
        if (!account) return;
        const plan = planSync(account, latestData.current?.collection ?? null, { force });
        if (plan.reload) await showAccount(client, gen);
        if (plan.input && (look?.mayStart ?? true) && (await stillCurrent(gen))) await startRemoteImport(client, plan.input, true);
      } catch (err) {
        // The account couldn't be read (no connection): nothing started, and the next check tries again after a wait.
        if (look) console.error(err);
        else if (await stillCurrent(gen)) {
          autoRetry.failed();
          setNotice({ background: syncFailedNotice(latestData.current?.collection?.discogs_username ?? undefined, errorMsg(err, msg("notices.discogsDown"))) });
        }
      } finally {
        syncs.end();
      }
    },
    [showAccount, startRemoteImport, readFresh, stillCurrent, syncs, autoRetry],
  );

  /**
   * "Try again" after the connection dropped for good, and coming back online: the saved import goes on. One that
   * started hours ago (a laptop asleep, a long time offline) starts over instead: its first pages are old by now.
   */
  const resumeImport = useCallback(() => {
    const lost = lostJob.current;
    if (!lost || !onScreen.shown) return;
    lostJob.current = null;
    if (!lost.options.background) setStatus((s) => (s.kind === "importing" ? { ...s, lost: false } : s));
    if (resumable(lost.job)) void followJob(lost.client, lost.job, lost.options);
    // A sync updates what the account has now, if it's still due.
    else if (lost.options.background) void syncAccount(lost.client, false);
    else void startRemoteImport(lost.client, syncInput(lost.job), false, lost.options.replacing);
  }, [followJob, syncAccount, startRemoteImport, onScreen]);
  useEffect(() => {
    window.addEventListener("online", resumeImport);
    return () => window.removeEventListener("online", resumeImport);
  }, [resumeImport]);

  // ------------------------------------------------------------ the demo open in two tabs
  // A change saved in another tab (a record taken out, added, a new map) shows
  // here too, so the next change made here doesn't overwrite it. So does the
  // demo being cleared there ("Start over", or saved into a new account).
  // While Next keeps this page hidden nothing is heard: what another tab saved
  // meanwhile is read when the page is shown again.
  const savedWhenLeft = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (mode !== "local") {
      savedWhenLeft.current = undefined;
      return;
    }
    const follow = () => {
      const snapshot = loadLocal();
      if (!snapshot) {
        // Gone there, so gone here too: this tab's next change would write the old demo back. Its notices go
        // with it (an Undo would save it again).
        if (!latestData.current) return;
        setData(null);
        setNotice({ reset: true });
        setStatus((s) => (s.kind === "ready" ? { kind: "onboarding" } : s));
        return;
      }
      // Only a demo already on screen follows along (onboarding stays as it is).
      setData((current) => (current ? fromSnapshot(snapshot, tRef.current("builder.cubeShelf")) : current));
    };
    const onStorage = (event: StorageEvent) => {
      // No key: the other tab cleared the whole storage.
      if (event.key === LOCAL_KEY || event.key === null) follow();
    };
    window.addEventListener("storage", onStorage);
    // Shown again: anything saved since the page was left, another tab saved. (Kept until followed: in development,
    // StrictMode runs this cleanup and this effect once more right away.)
    let missed: ReturnType<typeof setTimeout> | undefined;
    if (savedWhenLeft.current !== undefined) {
      if (savedWhenLeft.current === savedDemoText()) savedWhenLeft.current = undefined;
      else
        missed = setTimeout(() => {
          savedWhenLeft.current = undefined;
          follow();
        }, 0);
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      clearTimeout(missed);
      // What's saved as the page is left (unless what was saved before is still to be followed).
      if (savedWhenLeft.current === undefined) savedWhenLeft.current = savedDemoText();
    };
  }, [mode]);

  // ------------------------------------------------------------ freshness in an open tab
  // The six-hour rule holds while the tab stays open: when it comes back into
  // view, gets focus, or every few minutes, data older than six hours is
  // updated (the owner's collection syncs, the browser demo is fetched again).
  // Signed in, coming back into view also looks at the account, whatever the
  // age of what's on screen: its collection may have been replaced in another
  // tab or on another device, and what's done here would apply to that one.
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  const lastFreshnessCheck = useRef(0);
  const lastLook = useRef(0);
  // Whose screen this is once their boot has run: until then, what's on screen is still the previous one's.
  const screenOwner = mode === "remote" ? `remote:${userId}` : mode;
  /** `shown`: the tab came back into view (focus, visibility, or Next showing this page again), not the timer. */
  const checkFreshness = useCallback(
    (shown: boolean) => {
      const current = latestData.current;
      // Not while a sync runs or starts, or a save is on its way, nor before the boot of whoever has the tab now.
      if (!current || statusRef.current.kind !== "ready" || syncs.busy || saves.busy || started.current !== screenOwner) return;
      const now = Date.now();
      // An update at most once a minute (focus and visibility often fire together), and after a failed one only once
      // its wait is over.
      const due = now - lastFreshnessCheck.current >= 60_000 && autoRetry.due(now);
      const lost = lostJob.current;
      if (lost) {
        // A sync whose connection dropped goes on from the job it saved, not from page 1: the connection may be back
        // without the browser saying so. (An import on the import screen waits for its "Try again".)
        if (due && lost.options.background) {
          lastFreshnessCheck.current = now;
          resumeImport();
        }
        return;
      }
      if (mode === "local") {
        if (!due || !isStale(current.fetchedAt)) return;
        lastFreshnessCheck.current = now;
        const snapshot = loadLocal();
        if (snapshot) void refreshLocalDemo(snapshot);
      } else if (mode === "remote" && supabase && current.collection) {
        if (due && isStale(current.collection.last_synced_at)) {
          lastFreshnessCheck.current = now;
          lastLook.current = now;
          // What the account has now: the collection on screen may have been replaced elsewhere.
          void syncAccount(supabase, false);
        } else if (shown && now - lastLook.current >= 60_000) {
          // A light look (the collection and any running import), at most once a minute: shown quietly when it changed.
          lastLook.current = now;
          void syncAccount(supabase, false, { mayStart: due });
        }
      }
    },
    [mode, screenOwner, supabase, refreshLocalDemo, syncAccount, resumeImport, syncs, saves, autoRetry],
  );
  // The times the page was left that this tab has already come back from.
  const hidesSeen = useRef(0);
  useEffect(() => {
    const onFocus = () => checkFreshness(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") checkFreshness(true);
    };
    const onTimer = () => checkFreshness(false);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const timer = setInterval(onTimer, FRESHNESS_CHECK_MS);
    // Next showing this page again (the brand link, then Back) is coming back into view too, with no event to say so:
    // checked once what was waiting while it was hidden has gone on. (Counted as seen only then: in development,
    // StrictMode runs this cleanup and this effect once more right away.)
    const shown =
      onScreen.hides !== hidesSeen.current
        ? setTimeout(() => {
            hidesSeen.current = onScreen.hides;
            checkFreshness(true);
          }, 0)
        : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
      clearTimeout(shown);
    };
  }, [checkFreshness, onScreen]);

  // ------------------------------------------------------------ boot
  // Signed out once Clerk knows: a pending import from an earlier page had its sign-up closed without an account.
  useEffect(() => {
    if (isLoaded && !isSignedIn) dropPendingImportBefore(performance.timeOrigin);
  }, [isLoaded, isSignedIn]);

  useEffect(() => {
    if (!mode) return;
    const key = mode === "remote" ? `remote:${userId}` : "local";
    if (mode === "remote" && !supabase) return;
    if (started.current === key) return;
    // Another account, or the browser demo, takes over the screen: what was said about the shelves before, and
    // its Undo (a demo's recompute would save the demo's shelves over the account's), goes with them.
    if (started.current !== null) setNotice({ reset: true });
    started.current = key;
    // What was started for whoever had the screen before stops here: their imports and syncs stop touching it,
    // and an import waiting for the connection, or a question waiting for an answer, isn't theirs to resume.
    generation.current++;
    const gen = generation.current;
    lostJob.current = null;
    removedByJob.current.clear();
    autoRetry.reset();
    pendingReplace.current = null;
    setSyncJob(null);
    setConnection("ok");

    if (mode === "local") {
      // ?start=demo is answered here, once. (A sign-up's ?pending stays in the address: it waits for the
      // account, which Clerk may report only after this boot.)
      const wantsDemo = startRequest.current === "demo";
      startRequest.current = null;
      void (async () => {
        const loaded = loadLocalWithMigration(demoNames().singles);
        const snapshot = loaded?.snapshot ?? null;
        if (snapshot) {
          setData(fromSnapshot(snapshot, tRef.current("builder.cubeShelf")));
          setStatus({ kind: "ready" });
          if (isStale(snapshot.fetchedAt)) await refreshLocalDemo(snapshot);
        } else if (wantsDemo) {
          await startLocalDemo();
        } else {
          setStatus({ kind: "onboarding" });
        }
      })();
      return;
    }

    const client = supabase!;
    void (async () => {
      // Ran as the browser demo until Clerk said someone is signed in: their account replaces what was on screen.
      setData(null);
      setStatus({ kind: "loading", message: msg("app.loadingShelf") });
      try {
        // Read again when the page was left while it loaded: what's decided here is decided on the account as it is now.
        const read = await readFresh(gen, () => reloadRemote(client));
        if (!read) return;
        const { state, next } = read;
        // Each asked for once, here: the demo (?start=demo, unless the browser demo already answered it), and the
        // collection a sign-up was opened for (only when this is that sign-up coming back with its nonce).
        const requested = startRequest.current;
        startRequest.current = null;
        const pending = claimPendingImport(takePendingParam());
        // Another collection was asked for while they have one (or a demo in this browser): ask first.
        const pendingTarget: ReplaceTarget | null = pending ? { source: "discogs", username: pending.username } : requested === "demo" ? { source: "demo" } : null;
        const local = !state.collection ? loadLocal() : null;
        const hasShelf = state.records.length > 0 || !!state.config;
        const differs = pendingTarget !== null && replacesCollection(state.collection, asCollection(pendingTarget));
        // Replacing the demo in this browser was already confirmed in the Collection panel: it isn't asked again.
        const askAboutLocal = !!local && pendingTarget?.source === "discogs" && !pending?.confirmed;
        if (pendingTarget && ((differs && hasShelf) || askAboutLocal)) {
          pendingReplace.current = { target: pendingTarget, next, local: !!local };
          setStatus({
            kind: "confirmReplace",
            target: pendingTarget,
            count: local ? withoutOtherFormats(local.records).length : state.records.length,
            current: local ? "demo" : kindOf(state.collection),
          });
          return;
        }
        if (pendingTarget?.source === "demo" && differs) {
          // Nothing on their shelf yet (an empty collection without shelves): nothing to lose, so no question.
          await startRemoteImport(client, { source: "demo" }, false);
          return;
        }
        if (pending) {
          // Their own collection again (another one, with a shelf to lose, was asked about above): a quiet update.
          if (hasShelf) {
            setData(next);
            setStatus({ kind: "ready" });
          }
          await startRemoteImport(client, { source: "discogs", username: pending.username }, hasShelf);
          return;
        }
        if (state.activeJob) {
          // A different collection than the one they have replaces it: show it as a full import, not a quiet re-sync.
          const job = state.activeJob;
          const replacing = hasShelf && replacesCollection(state.collection, job);
          const background = !!state.config && !replacing;
          if (hasShelf) setData(next);
          if (background) setStatus({ kind: "ready" });
          else {
            const scratch = isZeroStart(job.discogs_username);
            setStatus({ kind: "importing", job, message: msg(scratch ? "importing.scratch" : "importing.importing"), scratch });
          }
          // Left running for hours (its tab closed mid-import): its first pages are old by now, so a new job reads the
          // collection again (the server retires the old one).
          if (resumable(job)) await followJob(client, job, { background, replacing });
          else await startRemoteImport(client, syncInput(job), background, replacing);
          return;
        }
        if (!hasShelf && state.lastJob?.status === "error") {
          // The last import failed (a typo, a private collection) and there's nothing to show: let them fix it.
          // With shelves (an empty collection started from scratch), the shelf shows instead.
          const job = state.lastJob;
          setStatus({ kind: "onboarding", error: importError(job, job.last_error), username: job.source === "discogs" ? retryUsername(job.discogs_username) : undefined });
          return;
        }
        if (!state.collection) {
          if (loadLocal() || requested === "demo") {
            await startRemoteImport(client, { source: "demo" }, false);
          } else {
            setStatus({ kind: "onboarding" });
          }
          return;
        }
        setData(next);
        setStatus({ kind: "ready" });
        let shown = next;
        if (state.config && misplacedRecords(next.records, state.config, next.placement).length > 0) {
          const fixed = await removeMisplaced(client, next);
          if (!(await stillCurrent(gen))) return;
          setData(fixed.data);
          shown = fixed.data;
        }
        if (!state.config && state.collection.source === "demo") {
          // A demo import that finished without its shelves (e.g. the tab closed at the end): build them now.
          await afterImport(client, undefined, gen);
        }
        if (isStale(state.collection.last_synced_at)) {
          // Just read: the collection the account has now (unless someone else took the tab over meanwhile).
          if (!(await stillCurrent(gen))) return;
          await startRemoteImport(client, syncInput(state.collection), true);
        } else if (state.config) {
          // Records off the map that fit go in, once the map is on screen: with a big collection that takes a moment.
          await afterPaint();
          if (!(await stillCurrent(gen))) return;
          const placed = placeNewRecords(shown.records, state.config, shown.placement);
          if (placed.moves.length > 0) {
            await afterImport(client, undefined, gen, { records: shown.records, config: state.config, placement: shown.placement, result: placed });
          }
        }
      } catch (err) {
        if (await stillCurrent(gen)) setStatus({ kind: "error", message: errorMsg(err, msg("notices.loadFailed")) });
      }
    })();
  }, [mode, userId, supabase, stillCurrent, readFresh, startLocalDemo, refreshLocalDemo, reloadRemote, startRemoteImport, followJob, afterImport, demoNames, autoRetry]);

  // ------------------------------------------------------------ actions
  /** The user confirmed: the other collection replaces theirs. */
  const confirmReplace = useCallback(async () => {
    const waiting = pendingReplace.current;
    if (!waiting || !supabase) return;
    pendingReplace.current = null;
    // A demo in this browser isn't a saved collection: importing simply leaves it behind.
    if (waiting.local) return void (await startRemoteImport(supabase, waiting.target, false));
    // Their shelf stays underneath, so a failed import (a typo, a private collection) lands back on it, with the reason.
    setData(waiting.next);
    await startRemoteImport(supabase, waiting.target, false, true);
  }, [supabase, startRemoteImport]);

  /** The user kept their collection. */
  const keepCollection = useCallback(async () => {
    const waiting = pendingReplace.current;
    if (!waiting || !supabase) return;
    pendingReplace.current = null;
    // The demo in this browser goes to the new account, as it would have without the detour.
    if (waiting.local) return void (await startRemoteImport(supabase, { source: "demo" }, false));
    setData(waiting.next);
    setStatus({ kind: "ready" });
  }, [supabase, startRemoteImport]);

  /** Syncs with Discogs now (it also gives a shared link six more hours): the collection the account has now. */
  const syncNow = useCallback(() => {
    if (mode !== "remote" || !supabase || !latestData.current?.collection || syncs.busy || saves.busy) return;
    void syncAccount(supabase, true);
  }, [mode, supabase, syncAccount, syncs, saves]);

  const startDemo = useCallback(() => {
    if (mode === "remote" && supabase) {
      clearPendingImport();
      const gen = generation.current;
      const target: ReplaceTarget = { source: "demo" };
      void (async () => {
        // What the account has now decides, not what this tab shows: the demo never replaces a collection
        // without the question (a busy demo's "Try again" after signing in, an old tab).
        setStatus({ kind: "loading", message: msg("app.loadingShelf") });
        let account: Awaited<ReturnType<typeof reloadRemote>> | null;
        try {
          account = await readFresh(gen, () => reloadRemote(supabase));
        } catch (err) {
          if (await stillCurrent(gen)) setStatus({ kind: "error", message: errorMsg(err, msg("notices.loadFailed")) });
          return;
        }
        if (!account) return;
        const { state, next } = account;
        if (hasContent(next) && replacesCollection(state.collection, asCollection(target))) {
          pendingReplace.current = { target, next, local: false };
          setStatus({ kind: "confirmReplace", target, count: state.records.length, current: kindOf(state.collection) });
          return;
        }
        await startRemoteImport(supabase, target, false);
      })();
    } else void startLocalDemo();
  }, [mode, supabase, stillCurrent, readFresh, reloadRemote, startLocalDemo, startRemoteImport]);

  /**
   * Imports a Discogs collection (or starts from scratch). Without an account it
   * waits for the sign-up; `confirmed` says the user already agreed to replace
   * the demo in this browser, so they aren't asked again after signing up.
   */
  const importDiscogs = useCallback(
    (username: string, options: { confirmed?: boolean } = {}) => {
      if (mode === "remote" && supabase) {
        // Another collection replaces theirs whenever they have something to lose (records, or shelves started from scratch).
        const current = latestData.current;
        const replacing = hasContent(current) && replacesCollection(current?.collection, { source: "discogs", discogs_username: username });
        void startRemoteImport(supabase, { source: "discogs", username }, !!current?.config && !replacing, replacing);
      } else {
        // Clerk didn't load: no sign-up can open (Clerk would open one later, unasked), so nothing waits for one.
        if (clerkFailed) return;
        // Kept for this sign-up only: its redirect brings the nonce back (any other sign-in leaves it behind).
        const url = pendingImportUrl(setPendingImport(username, options));
        clerk.openSignUp({ forceRedirectUrl: url, signInForceRedirectUrl: url });
      }
    },
    [mode, supabase, startRemoteImport, clerk, clerkFailed],
  );

  // What the screens get: automatic shelf names in the current language (saved shelves keep what they were saved with).
  const shownData = useMemo(() => (data?.config ? { ...data, config: localizeShelfNames(data.config, locale) } : data), [data, locale]);
  const views: MediaView[] = useMemo(() => (shownData?.config ? buildViews(shownData.records, shownData.config, shownData.placement) : []), [shownData]);

  /** What "Generate map" would do, before saving. */
  const previewMap = useCallback(
    (config: ShelfConfig): MapPreview => {
      const records = data?.records ?? [];
      const { byPosition, layout } = computeInitial(records, config);
      const hasMap = !!data?.config && (data?.placement.size ?? 0) > 0;
      return {
        config,
        // Compared compartment by compartment: reordering shelves of different formats moves nobody.
        changed: hasMap ? relayoutMoves(data!.placement, data!.config!.furniture, byPosition, config.furniture).length : byPosition.size,
        placed: byPosition.size,
        leftover: SHELF_MEDIA.reduce((n, m) => n + layout.groups[m].leftover.length - layout.groups[m].unshelved.length, 0),
        unshelved: SHELF_MEDIA.filter((m) => layout.groups[m].unshelved.length > 0).map((m) => ({
          media: m,
          count: layout.groups[m].unshelved.length,
          sections: sectionsOf(layout.groups[m].slots),
        })),
        notPlaced: layout.notPlaced.length,
        hasMap,
        slackReduced: SHELF_MEDIA.some((m) => layout.groups[m].slackReduced),
      };
    },
    [data],
  );

  /**
   * Saves the shelves and lays the map out again. Resolves true only once it's
   * saved (signed in: saved and loaded back, each step within SAVE_TIMEOUT_MS;
   * a save whose answer never came counts once the shelves on the server are
   * these). On false nothing changed here, and the caller keeps the edits so
   * the user can try again: the moves are always counted against the map on
   * screen, so trying again after a save that landed unnoticed counts right.
   * Its answer shows only on the screen it was pressed on: once the page is on
   * screen again, if it was left, and never once another account, or the
   * browser demo, took the tab over (false then).
   */
  const generateMap = useCallback(
    async (config: ShelfConfig): Promise<boolean> => {
      if (!data) return false;
      const gen = generation.current;
      // The account it's saved for: its Undo never touches anyone else's shelves.
      const owner = started.current;
      beginSave();
      try {
        const preview = previewMap(config);
        let result: { next: AppData; plan: RecomputePlan } | null;
        if (mode === "remote" && supabase) {
          result = await recomputeRemote(
            {
              load: async () => (await reloadRemote(supabase)).next,
              save: (target, event, signal) => saveSetupRemote(supabase, config, target, event, signal),
            },
            data,
            config,
            SAVE_TIMEOUT_MS,
          );
        } else {
          // Saved in this browser first: when it can't be, its warning stays and nothing changes.
          result = recomputeLocal(data, config, persistLocal);
        }
        if (!result || !(await stillCurrent(gen))) return false;
        setData(result.next);
        const { plan } = result;
        const hasMap = !!plan.before;
        const changed = plan.moves.length;
        const undo: LayoutUndo | null = plan.before ? { ...plan.before, moves: plan.moves, owner } : null;
        // A whole new layout: a sync's list of moves still waiting named compartments of the old one.
        setNotice({
          newLayout: {
            tone: preview.leftover > 0 ? "warning" : "success",
            msg:
              preview.leftover > 0
                ? msg("notices.mapLeftover", { count: preview.leftover })
                : hasMap
                  ? changed === 0
                    ? msg("notices.mapUpdatedNone")
                    : msg("notices.mapUpdated", { count: changed })
                  : preview.placed === 0 && data.records.length === 0
                    ? msg("notices.mapGeneratedEmpty")
                    : msg("notices.mapGenerated", { count: preview.placed }),
            ...(undo ? { undoLayout: undo } : {}),
          },
        });
        return true;
      } catch {
        return false;
      } finally {
        endSave();
      }
    },
    [data, mode, supabase, previewMap, reloadRemote, persistLocal, beginSave, endSave, stillCurrent],
  );

  /**
   * "Undo" on "Map updated": the shelves, the settings, and every record go back to where they were before the
   * recompute. Records placed since (a sync's new ones) go back in through insertion, into the restored layout.
   */
  const undoLayout = useCallback(
    async (undo: LayoutUndo) => {
      const current = latestData.current;
      if (!current) return;
      // Made for another account, or for the browser demo before signing in: it never touches the shelves here.
      if (undo.owner !== started.current) return void setNotice({ dismiss: true });
      const gen = generation.current;
      beginSave();
      try {
        let restored: RestoredMap;
        if (mode === "remote" && supabase) {
          restored = restoredPlacement(current.records, current.placement, undo);
          const moves = undoMoves(undo, restored);
          const event: LayoutEvent = { kind: "relayout", moves, movedCount: moves.length };
          // Each step within its own time limit; an answer that never came counts once the shelves on the server are these.
          const result = await saveShelves(
            {
              save: (signal) => saveSetupRemote(supabase, undo.config, placementByPosition(restored.placement, undo.config.furniture), event, signal),
              load: async () => (await reloadRemote(supabase)).next,
            },
            undo.config,
            shelfKeys(current.config),
            SAVE_TIMEOUT_MS,
          );
          if (!result.saved) throw new Error("The map wasn't put back.");
          // Another account, or the browser demo, took the tab over meanwhile: nothing of this shows there.
          if (!(await stillCurrent(gen))) return;
          setData(result.next);
        } else {
          const result = undoLocal(current, undo, persistLocal);
          // This browser couldn't save it: nothing changed, and its warning stays with the Undo, to try again.
          if (!result) return void setNotice({ tone: "warning", msg: msg("notices.localSaveFailed"), undoLayout: undo });
          restored = result.restored;
          setData(result.next);
        }
        setNotice({
          newLayout: {
            tone: "info",
            msg:
              restored.placed > 0
                ? msg("notices.mapUndoneWithNew", {
                    placed: msg("notices.newPlaced", { count: restored.placed, moves: msg("notices.moves", { count: restored.moves.length }) }),
                  })
                : msg("notices.mapUndone"),
            ...(restored.moves.length > 0 ? { moves: restored.moves } : {}),
          },
        });
      } catch {
        // Nothing changed: the Undo stays, to try again (on the screen it was pressed on).
        if (await stillCurrent(gen)) setNotice({ tone: "warning", msg: msg("notices.mapUndoFailed"), undoLayout: undo });
      } finally {
        endSave();
      }
    },
    [mode, supabase, reloadRemote, persistLocal, beginSave, endSave, stillCurrent],
  );

  /**
   * Saves a change made in generation `gen` and shows it; false when the browser demo couldn't be saved (nothing
   * changes, and its warning stays), or when another account took the tab over meanwhile (nothing shows).
   */
  const applyChange = useCallback(
    async (gen: number, placement: Placement, moves: Move[], event: LayoutEvent, extraRecords: StoredRecord[] = [], patch: Partial<AppData> = {}): Promise<boolean> => {
      if (!data) return false;
      const records = extraRecords.length ? [...data.records, ...extraRecords] : data.records;
      const next: AppData = { ...data, ...patch, records, placement };
      if (mode === "remote" && supabase) {
        await applyPlacementsRemote(supabase, placement, moves, event);
        if (!(await stillCurrent(gen))) return false;
      } else if (!persistLocal(next, { kind: event.kind, movedCount: event.movedCount })) {
        return false;
      }
      setData(next);
      return true;
    },
    [data, mode, supabase, persistLocal, stillCurrent],
  );

  /** "Add a new record": the naive insertion, computed without saving. */
  const previewInsert = useCallback(
    (input: RecordInput): InsertPreview | null => {
      if (!data?.config) return null;
      const record: StoredRecord = { ...input, id: `new-${input.discogs_release_id}`, origin: "added" };
      const view = views.find((v) => v.media === groupOf(record));
      if (!view || view.index.slots.length === 0) {
        return { record, media: null, target: null, moves: [], movedCount: 0, overflow: [], placement: data.placement };
      }
      const settings = toSortSettings(data.config.settings);
      const group = data.records.filter((r) => groupOf(r) === view.media && data.placement.has(r.id)).map(toLayoutRecord);
      const layoutRecord = toLayoutRecord(record);
      const result = insertRecord({ ...restrictToSection(view.index.slots, group, layoutRecord), placement: data.placement, settings }, layoutRecord, "minimum");
      return { record, media: view.media, target: result.target, moves: result.moves, movedCount: result.movedCount, overflow: result.overflow, placement: result.placement };
    },
    [data, views],
  );

  /**
   * "Add a new record": saves it and inserts it. `fetchedAt` is when its data came from Discogs, by the server's
   * clock (the release or search route says): the record is stored with that time, never a later one, and a copy
   * older than the collection's sync time (or the browser demo's) brings that time back, so the next update comes in
   * time to refresh it. Without it, an account stores the database's time, never this device's, which may be off.
   */
  const addRecord = useCallback(
    async (input: RecordInput, fetchedAt?: string | null) => {
      if (!data?.config) return null;
      const gen = generation.current;
      beginSave();
      try {
        const patch: Partial<AppData> = {};
        let stored: StoredRecord;
        if (mode === "remote" && supabase && userId) {
          stored = await addRecordRemote(supabase, userId, input, fetchedAt ?? undefined);
          const collection = data.collection;
          // No further back than a day, here as in the database: the nightly purge reads the same time.
          const lowered = fetchedAt ? loweredSyncTime(collection?.last_synced_at, fetchedAt) : null;
          if (collection && lowered) {
            // At worst (not saved) the next sync comes a few minutes late, and refreshes the record all the same.
            await lowerSyncedAtRemote(supabase, collection.id, lowered).catch((err: unknown) => console.error(err));
            patch.collection = { ...collection, last_synced_at: lowered };
          }
          // Another account, or the browser demo, took the tab over meanwhile: these shelves aren't on screen anymore (the
          // record waits off the map, and that account's next visit places it).
          if (!(await stillCurrent(gen))) return null;
        } else {
          // The browser demo keeps its own times (no database here): without the server's, this device's.
          const syncedAt = fetchedAt ?? new Date().toISOString();
          stored = { ...input, id: `a${input.discogs_release_id}-${Date.now().toString(36)}`, origin: "added", synced_at: syncedAt };
          patch.fetchedAt = oldestFetch([data.fetchedAt, syncedAt], syncedAt);
        }
        const view = views.find((v) => v.media === groupOf(stored));
        if (!view || view.index.slots.length === 0) {
          const next: AppData = { ...data, ...patch, records: [...data.records, stored] };
          // The browser demo couldn't save it: not added, and the warning stays.
          if (mode !== "remote" && !persistLocal(next)) return null;
          setData(next);
          return { stored, preview: null };
        }
        const settings = toSortSettings(data.config.settings);
        const group = data.records.filter((r) => groupOf(r) === view.media && data.placement.has(r.id)).map(toLayoutRecord);
        const layoutRecord = toLayoutRecord(stored);
        const result = insertRecord({ ...restrictToSection(view.index.slots, group, layoutRecord), placement: data.placement, settings }, layoutRecord, "minimum");
        try {
          // The browser demo couldn't save it: not added, and the warning that says so stays (no "Record added" over it).
          if (!(await applyChange(gen, result.placement, result.moves, { kind: "insert", moves: result.moves, movedCount: result.movedCount }, [stored], patch))) return null;
        } catch (err) {
          if (mode === "remote" && supabase) await supabase.from("records").delete().eq("id", stored.id);
          throw err;
        }
        // The truth about what happened: no room for it, a record pushed off the shelves, or the moves it takes.
        const summary = summarizeInsert(result, stored.id);
        const titleOf = (id: string) => data.records.find((r) => r.id === id)?.title ?? "";
        const named = pushedOffNamed(summary);
        setNotice({
          tone: summary.placed && summary.pushedOff.length === 0 ? "success" : "warning",
          msg: addedNotice(summary, titleOf),
          releaseId: named === null ? undefined : data.records.find((r) => r.id === named)?.discogs_release_id,
          moves: result.moves,
          undo: { recordId: stored.id, moves: result.moves },
        });
        return { stored, preview: result };
      } catch (err) {
        const reason = errorMsg(err, msg("notices.addFailed"), msg("errors.offlineSave"));
        if (await stillCurrent(gen)) setNotice({ tone: "warning", msg: reason });
        return null;
      } finally {
        endSave();
      }
    },
    [data, mode, supabase, userId, views, applyChange, persistLocal, beginSave, endSave, stillCurrent],
  );

  /**
   * Removes a record added by hand (imported ones come back with the next sync:
   * they're removed on Discogs). Its place is left free; no other record moves.
   * With `moves` (Undo right after adding it), the records its insertion
   * pushed go back to where they were.
   */
  const removeRecord = useCallback(
    async (recordId: string, moves: Move[] = []) => {
      const current = latestData.current;
      if (!current) return false;
      const record = current.records.find((r) => r.id === recordId);
      if (!record || record.origin !== "added") return false;
      const gen = generation.current;
      beginSave();
      try {
        const placement = new Map(current.placement);
        placement.delete(recordId);
        // Undo: move back the records the insertion pushed, if they're still where it left them, and the one it
        // pushed off the shelves, if it's still off them (its room is free again).
        const back = undoAddMoves(placement, recordId, moves, new Set(current.records.map((r) => r.id)));
        for (const m of back) placement.set(m.recordId, m.to!);
        if (mode === "remote" && supabase) {
          const { error } = await supabase.from("records").delete().eq("id", recordId);
          if (error) throw new Error("delete");
          // Another account, or the browser demo, took the tab over meanwhile: its shelves aren't touched, nothing shows.
          if (!(await stillCurrent(gen))) return false;
          if (back.length > 0) await applyPlacementsRemote(supabase, placement, back, { kind: "insert", moves: back, movedCount: back.length });
          if (!(await stillCurrent(gen))) return false;
        }
        const next: AppData = { ...current, records: current.records.filter((r) => r.id !== recordId), placement };
        if (mode !== "remote" && !persistLocal(next)) {
          // The browser demo couldn't save it: the record stays, and the warning keeps an Undo to try again.
          if (moves.length > 0) setNotice({ tone: "warning", msg: msg("notices.localSaveFailed"), undo: { recordId, moves } });
          return false;
        }
        setData(next);
        setNotice({
          tone: "info",
          msg:
            moves.length > 0
              ? msg("notices.undone", { title: record.title })
              : // Started from scratch: there's no Discogs collection to mention.
                msg(current.collection?.source === "discogs" && isZeroStart(current.collection.discogs_username) ? "notices.removedScratch" : "notices.removed", {
                  title: record.title,
                }),
          releaseId: record.discogs_release_id,
          moves: back.length > 0 ? back : undefined,
        });
        return true;
      } catch (err) {
        const reason = errorMsg(err, msg("notices.removeFailed"), msg("errors.offlineSave"));
        if (await stillCurrent(gen)) setNotice({ tone: "warning", msg: reason });
        return false;
      } finally {
        endSave();
      }
    },
    [mode, supabase, persistLocal, beginSave, endSave, stillCurrent],
  );

  /** Takes a record out to a temporary location (created if it's new). It keeps its spot on the shelf. */
  const takeOut = useCallback(
    async (recordId: string, name: string): Promise<TempLocation | null> => {
      const trimmed = name.trim().slice(0, 60);
      if (!data || !trimmed) return null;
      const gen = generation.current;
      beginSave();
      try {
        // The same place in any language ("Gig bag" is the "Bolso de DJ" picked in Spanish), so it isn't made twice.
        let location = (data.locations ?? []).find((l) => samePlaceName(l.name, trimmed));
        if (mode === "remote" && supabase && userId) {
          if (!location) {
            location = await ensureLocationRemote(supabase, userId, trimmed);
            if (!(await stillCurrent(gen))) return null;
          }
          await setRecordLocationRemote(supabase, recordId, location.id);
          // Another account, or the browser demo, took the tab over meanwhile: nothing of this shows there.
          if (!(await stillCurrent(gen))) return null;
        } else if (!location) {
          location = { id: `loc-${Date.now().toString(36)}`, name: trimmed };
        }
        const found = location;
        const locations = (data.locations ?? []).some((l) => l.id === found.id) ? (data.locations ?? []) : [...(data.locations ?? []), found];
        const records = data.records.map((r) => (r.id === recordId ? { ...r, temp_location_id: found.id, taken_out_at: new Date().toISOString() } : r));
        const next: AppData = { ...data, records, locations };
        // The browser demo couldn't save it: the record stays on the shelf, and the warning stays.
        if (mode !== "remote" && !persistLocal(next)) return null;
        setData(next);
        // A suggested place is said in the language shown when the notice is read.
        const suggestion = placeSuggestionOf(found.name);
        setNotice({ tone: "info", msg: msg("temp.takenOut", { location: suggestion ? msg(`temp.suggestions.${suggestion}`) : found.name }) });
        return found;
      } catch (err) {
        const reason = errorMsg(err, msg("temp.failed"), msg("errors.offlineSave"));
        if (await stillCurrent(gen)) setNotice({ tone: "warning", msg: reason });
        return null;
      } finally {
        endSave();
      }
    },
    [data, mode, supabase, userId, persistLocal, beginSave, endSave, stillCurrent],
  );

  /** Puts a record back: its spot never changed, so the card and the map show where. */
  const putBack = useCallback(
    async (recordId: string): Promise<boolean> => {
      if (!data) return false;
      const gen = generation.current;
      beginSave();
      try {
        if (mode === "remote" && supabase) {
          await setRecordLocationRemote(supabase, recordId, null);
          // Another account, or the browser demo, took the tab over meanwhile: nothing of this shows there.
          if (!(await stillCurrent(gen))) return false;
        }
        const records = data.records.map((r) => (r.id === recordId ? { ...r, temp_location_id: null, taken_out_at: null } : r));
        const next: AppData = { ...data, records };
        // The browser demo couldn't save it: the record stays out, and the warning stays.
        if (mode !== "remote" && !persistLocal(next)) return false;
        setData(next);
        setNotice({ tone: "success", msg: msg("temp.putBack") });
        return true;
      } catch (err) {
        const reason = errorMsg(err, msg("temp.failed"), msg("errors.offlineSave"));
        if (await stillCurrent(gen)) setNotice({ tone: "warning", msg: reason });
        return false;
      } finally {
        endSave();
      }
    },
    [data, mode, supabase, persistLocal, beginSave, endSave, stillCurrent],
  );

  const resetLocal = useCallback(() => {
    clearLocal();
    setData(null);
    setStatus({ kind: "onboarding" });
  }, []);

  return {
    mode,
    /** Clerk knows whether someone is signed in: what asks to sign up can open Clerk's sign-up. */
    authReady: isLoaded,
    /** Clerk couldn't load: the demo runs in this browser, and signing in isn't available right now. */
    authUnavailable: clerkFailed,
    status,
    data: shownData,
    views,
    syncJob,
    /** "retrying" while an import step is tried again after a dropped connection. */
    connection,
    notice,
    busy,
    pendingImport: typeof window === "undefined" ? null : (retryUsername(peekPendingImport()?.username) ?? null),
    dismissNotice: () => setNotice({ dismiss: true }),
    startDemo,
    importDiscogs,
    startFromZero: () => importDiscogs(ZERO_START.username),
    confirmReplace,
    keepCollection,
    resumeImport,
    previewMap,
    generateMap,
    undoLayout,
    previewInsert,
    addRecord,
    takeOut,
    putBack,
    removeRecord,
    syncNow,
    resetLocal,
  };
}

export type ShelfApp = ReturnType<typeof useShelfApp>;
