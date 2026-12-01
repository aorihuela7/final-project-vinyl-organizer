"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { useSupabase } from "@/lib/supabase/browser";
import { TourOffer, TourOverlay, TourWaiting, useTourState, useTourSteps } from "./tour";
import { START_TOUR_EVENT, helpBeforeMap, tourSelection, type TourStepId } from "@/lib/tour";
import { useSearchParams } from "next/navigation";
import { SignUpButton } from "@clerk/nextjs";
import { isZeroStart } from "@/lib/config";
import { replaceConfirmText } from "@/lib/import/confirm";
import { clearPendingImport } from "@/lib/local/pending";
import { clearSetupDraft, loadSetupDraft, saveSetupDraft } from "@/lib/local/setup-draft";
import { hintDone, markHintDone, subscribeHints } from "@/lib/local/hints";
import { suggestSpreading } from "@/lib/shelf/spread-hint";
import type { ShelfMedia, Slot } from "@/lib/layout";
import { groupOf, mediaInShelfOrder, offMapCounts, offMapReasons, preparedAlready, prepareShelves, savedShelvesKey, suggestedConfig, type StoredRecord } from "@/lib/shelf/model";
import { draftDiffers, localizeDraft } from "@/lib/shelf/localize";
import { randomRecordId, tryArtists } from "@/lib/try-records";
import { pickedLine, recordSummary, sectionNames, slotTitle } from "@/lib/shelf/describe";
import { CompartmentSheet } from "./compartment-sheet";
import { ImportProgress } from "./import-progress";
import { MapView } from "./map-view";
import { BrassRail } from "./brass-rail";
import { SimulatorCard } from "./simulator-card";
import { OutOfShelfPanel } from "./temporary";
import { ShareCard } from "./share-card";
import { toSortSettings } from "@/lib/shelf/model";
import { Onboarding } from "./onboarding";
import { RecordCard, RecordCardEmpty, findLocation, recordCardLabelledBy } from "./record-details";
import { TryRecords } from "./try-records";
import { useMediaQuery } from "./use-media-query";
import { SearchRow } from "./search-panel";
import { SetupView, type PreparedShelf, type SetupDraft } from "./setup-view";
import { Sheet } from "./sheet";
import { AddRecord, type ChosenRecord } from "./add-record";
import { MoveList, SingleMove } from "./move-list";
import { DiscogsAttribution } from "./discogs-attribution";
import { attributionHref, noticeReleases } from "@/lib/discogs/attribution";
import { CollectionPanel } from "./collection-panel";
import { useShelfApp, type Notice } from "./use-shelf-app";
import { useTourParam } from "./use-tour-param";
import { useDeadline } from "./use-deadline";
import { focusMapTab, focusRecordCard, focusSearch, jumpToSlot, slotButton } from "./map-focus";
import { passFocus } from "./pass-focus";
import { onLocaleChange, useI18n } from "@/i18n/client";
import { renderMsg } from "@/i18n/core";
import { scrollBehavior } from "@/lib/motion";
import { Banner, btnDangerSm, btnPrimary, btnPrimarySm, btnSecondary, btnSecondarySm, btnText, card, hitArea } from "../ui";
import { collectionSummary } from "./summary";

export function ShelfApp() {
  const params = useSearchParams();
  const app = useShelfApp(params.get("start"));
  const tr = useI18n();
  const { t, locale, list } = tr;
  // Larger screens show the record card in a column next to the shelves; phones open it as a bottom sheet.
  const wide = useMediaQuery("(min-width: 900px)");
  const [tab, setTab] = useState<"map" | "setup">("map");
  const [openSlot, setOpenSlot] = useState<Slot | null>(null);
  const [openRecord, setOpenRecordState] = useState<string | null>(null);
  // The record the user last looked at: its spine is marked when they open its compartment.
  const [lastRecord, setLastRecord] = useState<string | null>(null);
  // The record just opened took focus to its card's heading (picked with the keyboard), which says it: the live line doesn't.
  const [cardFocused, setCardFocused] = useState(false);
  const setOpenRecord = (id: string | null, focusesCard = false) => {
    setOpenRecordState(id);
    setCardFocused(focusesCard);
    if (id) setLastRecord(id);
  };
  // The found record: its compartment gets the mustard outline and the record turns mustard.
  const [found, setFound] = useState<string | null>(null);
  // A compartment highlighted briefly after jumping to it from the rail.
  const [flashSlot, setFlashSlot] = useState<string | null>(null);
  const jumpTo = useCallback((slotId: string) => {
    // Focus goes with it, so Tab goes on from the compartment instead of from a rail now off-screen.
    jumpToSlot(slotId);
    setFlashSlot(slotId);
    setTimeout(() => setFlashSlot((s) => (s === slotId ? null : s)), 1600);
  }, []);
  /** Marks the record on the map and, unless `scroll` is false, brings its compartment into view. */
  const showFound = useCallback((id: string | null, scroll = true) => {
    setFound(id);
    if (!id || !scroll) return;
    // Two frames later, once the outline is on the new compartment.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.querySelector('[data-map] [data-found="true"]')?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
      }),
    );
  }, []);

  const [adding, setAdding] = useState(false);
  // A shelf added or made bigger for a format (from "Add a new record" or the map), open in Shelves & order…
  const [prepared, setPrepared] = useState<PreparedShelf | null>(null);
  // …and the record waiting for it, which opens again in "Add a new record" once the map is generated.
  const [pendingAdd, setPendingAdd] = useState<ChosenRecord | null>(null);
  // Read when a save finishes: the record still waiting then (leaving Shelves & order drops it), not the one when Generate was pressed.
  const pendingAddRef = useRef<ChosenRecord | null>(null);
  useEffect(() => {
    pendingAddRef.current = pendingAdd;
  }, [pendingAdd]);
  // The waiting record's title is Discogs data: it leaves the banner six hours after Discogs sent it ("Add a new
  // record" opens again without the record, and asks to search again).
  useDeadline(prepared?.title ? (pendingAdd?.shownUntil ?? null) : null, () => setPrepared((p) => (p ? { ...p, title: null, releaseId: null } : p)));

  const { userId } = useAuth();

  // ------------------------------------------------------------ Shelves & order's unsaved edits
  // They live here, not in SetupView, so switching to the map and back keeps them. Undefined until something is
  // edited or dropped in this visit: until then the edits kept for this tab, if any, are the ones (see keptDraft).
  const [setupDraft, setSetupDraft] = useState<SetupDraft | null | undefined>(undefined);
  const records = app.data?.records;
  const savedConfig = app.data?.config ?? null;
  const hasConfig = !!savedConfig;
  const suggestedNames = useMemo(() => ({ cube: t("builder.cubeShelf"), single: t("builder.suggestedSingles"), cd: t("builder.suggestedCds") }), [t]);
  // Before the first map: the suggested shelves (made once, so their keys stay put while they're edited).
  const suggestion = useMemo(() => (records && !hasConfig ? suggestedConfig(records, suggestedNames) : null), [records, hasConfig, suggestedNames]);
  const setupInitial = savedConfig ?? suggestion;
  // Edits belong to this account, this collection, and these saved shelves: when any of them changes (a recompute
  // or its Undo saved, here or in another tab), they're dropped. Shelf names don't count: a language switch keeps them.
  const draftBase = JSON.stringify([app.mode, app.data?.collection?.source ?? null, app.data?.collection?.discogs_username ?? null, savedShelvesKey(savedConfig)]);
  // Leaving the app (the browser's back button, the brand link) is a client-side navigation nothing can stop or warn
  // about. Next keeps a page it just left alive, but not once other pages were visited, nor after a full load (a
  // reload, a bookmark): so the edits are also kept for the tab, per account, and come back when the app opens again
  // on the same collection and saved shelves.
  const draftOwner = app.mode === "remote" ? (userId ? `remote:${userId}` : null) : app.mode === "local" ? "local" : null;
  const draftReady = !!app.data && !!setupInitial;
  const keptDraft = useMemo(() => {
    const kept = setupDraft === undefined && draftOwner && draftReady ? loadSetupDraft(draftOwner, draftBase) : null;
    // Kept in another language (switched since, then reloaded): its automatic names come back in this one.
    return kept ? localizeDraft(kept, locale) : null;
  }, [setupDraft, draftOwner, draftReady, draftBase, locale]);
  const currentDraft = setupDraft === undefined ? keptDraft : setupDraft;
  const edits = currentDraft?.base === draftBase ? currentDraft : null;
  // Compared in the language on screen: automatic names left in the language the edits were started in aren't a change.
  const dirty = useMemo(() => !!edits && !!setupInitial && draftDiffers(edits.config, setupInitial, locale), [edits, setupInitial, locale]);
  // A language switch: the edits' automatic names follow it, once (never while a name is being typed).
  useEffect(() => onLocaleChange((next) => setSetupDraft((d) => (d ? localizeDraft(d, next) : d))), []);
  const editSetup = useCallback(
    (change: (draft: SetupDraft) => SetupDraft) =>
      setSetupDraft((prev) => {
        if (!setupInitial) return prev;
        const from = prev === undefined ? keptDraft : prev;
        return change(from?.base === draftBase ? from : { base: draftBase, config: structuredClone(setupInitial), removed: [] });
      }),
    [draftBase, setupInitial, keptDraft],
  );
  // Leaving the page (reload, closing the tab) with unsaved edits asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  // What's kept for the tab follows the edits: written while they differ from what's saved, removed once they're
  // saved, discarded, undone by hand, or made for shelves that changed since. Someone else's (before signing up or
  // out) goes too, as it does in memory.
  const keptOwner = useRef<string | null>(null);
  useEffect(() => {
    if (!draftOwner || !draftReady) return;
    if (keptOwner.current && keptOwner.current !== draftOwner) clearSetupDraft(keptOwner.current);
    keptOwner.current = draftOwner;
    if (edits && dirty) saveSetupDraft(draftOwner, edits);
    else clearSetupDraft(draftOwner);
  }, [draftOwner, draftReady, edits, dirty]);

  const byId = useMemo(() => new Map((app.data?.records ?? []).map((r) => [r.id, r])), [app.data?.records]);
  // The records on the map in shelf order (the map's order of format groups): "Try:" offers the artists with the most of them.
  const placed = useMemo(() => {
    const furniture = app.data?.config?.furniture;
    return furniture ? mediaInShelfOrder(furniture).flatMap((media) => app.views.find((v) => v.media === media)?.index.sorted ?? []) : [];
  }, [app.data?.config?.furniture, app.views]);
  const tryArtistList = useMemo(() => tryArtists(placed), [placed]);
  /** Removes a record added by hand, closing its card and clearing the map's mark first. */
  const removeOpen = async (id: string) => {
    // "Remove it", which keeps focus while the removal saves.
    const button = document.activeElement;
    const ok = await app.removeRecord(id);
    if (!ok) return;
    setOpenRecord(null);
    if (found === id) showFound(null);
    // Next to the map the card goes with the button: focus goes to the search, as Escape in the card does. (On a
    // phone the card's sheet closes, giving focus to the record's compartment.)
    if (wide) passFocus(button, () => document.querySelector<HTMLElement>("[data-collection-search]"));
  };

  // ------------------------------------------------------------ guided tour
  // Started from scratch: once records pile into a compartment, a one-time hint says Generate map spreads them.
  const spreadHint = `spread:${userId ?? "local"}`;
  const spreadHintDone = useSyncExternalStore(subscribeHints, () => hintDone(spreadHint), () => true);
  const supabase = useSupabase();
  // The tour runs on any map, even an empty one (started from scratch): it waits for the map, not for records.
  const mapShown = !!app.data?.config;
  const tour = useTourState({
    mode: app.mode,
    userId,
    supabase,
    // The first demo visit, or right after signing up (even before there are records).
    ready: app.status.kind === "ready" || (app.mode === "remote" && app.status.kind === "onboarding"),
    hasMap: mapShown,
  });
  const { start: startTour, accept: acceptTour } = tour;
  const { mode, startDemo } = app;
  const screen = app.status.kind;
  const startTourOnMap = useCallback(() => {
    // Before the first map: start as soon as the shelf is ready; on the first screen without an account, on the demo.
    if (!mapShown) {
      if (helpBeforeMap({ mode, screen }) === "demo") startDemo();
      return acceptTour();
    }
    setTab("map");
    setOpenSlot(null);
    setAdding(false);
    // Like leaving Shelves & order: unsaved edits stay, a record waiting for a shelf doesn't.
    setPendingAdd(null);
    setPrepared(null);
    startTour();
  }, [mapShown, startTour, acceptTour, mode, screen, startDemo]);
  // "Help" in the header, or /app?tour=1 from another page.
  useEffect(() => {
    const onStart = () => startTourOnMap();
    window.addEventListener(START_TOUR_EVENT, onStart);
    return () => window.removeEventListener(START_TOUR_EVENT, onStart);
  }, [startTourOnMap]);
  const wantsTour = params.get("tour") === "1";
  useTourParam(wantsTour, app.status.kind !== "loading", startTourOnMap);
  // An empty map has no record to open and no rail: those steps are skipped.
  const { steps: tourSteps, sample } = useTourSteps("owner", app.views, app.data?.config ?? null, wide);
  // While the tour runs, the map shows its example record; the user's own selection waits, untouched, until it ends.
  const [tourStep, setTourStep] = useState<TourStepId | null>(null);
  const touring = tour.active && mapShown;
  const tourView = touring ? tourSelection(tourStep, sample?.id ?? null) : null;
  const shownFound = tourView ? tourView.found : found;
  const shownOpen = tourView ? tourView.open : openRecord;
  const endTour = (finished: boolean) => {
    setTourStep(null);
    tour.end(finished);
  };
  // With ?tour=1 the tour starts by itself, so the offer doesn't flash first.
  const tourOffer = tour.offer && !wantsTour ? <TourOffer onAccept={tour.accept} onDecline={tour.decline} /> : null;
  // Clerk couldn't load: the demo still works here, and the visitor knows why signing up does nothing.
  const authUnavailable = app.authUnavailable ? <Banner tone="warning">{t("app.authUnavailable")}</Banner> : null;
  const tourWaiting = tour.waiting ? <TourWaiting /> : null;

  if (app.status.kind === "loading") {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-muted" role="status" aria-live="polite">
        <span className="size-8 animate-spin rounded-full border-4 border-brass-light border-t-walnut" aria-hidden />
        <p>{renderMsg(t, app.status.message)}</p>
      </div>
    );
  }
  if (app.status.kind === "onboarding")
    return (
      <div className="flex flex-col gap-4">
        {authUnavailable}
        {tourOffer}
        {tourWaiting}
        <Onboarding app={app} />
      </div>
    );
  if (app.status.kind === "confirmReplace") {
    const { target, count, current } = app.status;
    const kind = target.source === "demo" ? "demo" : isZeroStart(target.username) ? "zero" : "discogs";
    const title =
      target.source === "demo"
        ? t("collection.confirmDemoTitle")
        : isZeroStart(target.username)
          ? t("collection.confirmZeroTitle")
          : t("collection.confirmTitle", { username: target.username });
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <Banner tone="warning" role="alert">
          <h1 id="replace-title" className="font-display text-lg text-ink">
            {title}
          </h1>
          <p className="mt-1">{replaceConfirmText(t, kind, current, count)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {/* Replacing deletes what they have: a danger action, not the main button. */}
            <button type="button" onClick={() => void app.confirmReplace()} className={btnDangerSm}>
              {t("collection.replace")}
            </button>
            <button type="button" onClick={() => void app.keepCollection()} className={btnSecondarySm}>
              {t("collection.keep")}
            </button>
          </div>
        </Banner>
      </div>
    );
  }
  if (app.status.kind === "importing")
    return (
      <div className="flex flex-col gap-4">
        {tourWaiting}
        <ImportProgress
          job={app.status.job}
          message={renderMsg(t, app.status.message)}
          scratch={app.status.scratch}
          retrying={app.connection === "retrying"}
          lost={app.status.lost}
          onRetry={app.resumeImport}
        />
      </div>
    );
  if (app.status.kind === "error" || !app.data) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-3">
        {/* A notice (why something failed) is never lost behind this card; there's no map here for its Undo or moves. */}
        {app.notice && (
          <NoticeBar notice={{ tone: app.notice.tone, msg: app.notice.msg, also: app.notice.also }} busy={app.busy} byId={byId} slotName={() => ""} onDismiss={app.dismissNotice} onUndo={() => {}} />
        )}
        <div className={`${card} flex flex-col gap-3 p-5`} role="alert">
          {/* The demo that couldn't load (busy for minutes, or no connection) gets a calm title, not "Something went wrong". */}
          <h1 className="font-display text-lg text-ink">{app.status.kind === "error" && app.status.retry === "demo" ? t("app.demoUnavailable") : t("app.errorTitle")}</h1>
          <p className="text-sm text-muted">{app.status.kind === "error" ? renderMsg(t, app.status.message) : t("app.nothingYet")}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => (app.status.kind === "error" && app.status.retry === "demo" ? app.startDemo() : window.location.reload())}
              className={btnPrimary}
            >
              {t("common.tryAgain")}
            </button>
            {app.mode === "local" && (
              <button type="button" onClick={app.resetLocal} className={btnSecondary}>
                {t("app.startOver")}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const data = app.data;
  const config = data.config;
  const views = app.views;
  // Why records are off the map: no shelf for their format, none outside the sections, or no room.
  const offMap = config ? offMapCounts(data.records, views) : [];
  const leftover = offMap.reduce((n, o) => n + o.noRoom, 0);
  // A format with no shelf (singles only go on singles shelves): its records stay off the map, and every count says so.
  const withoutShelf = offMap.filter((o) => o.noShelf > 0);
  const outsideSections = offMap.filter((o) => o.outsideSections > 0);
  const recordInSheet = shownOpen ? byId.get(shownOpen) : undefined;
  // "Demo ready": said in the demo's own banner.
  const demoReady = app.mode === "local" && app.notice?.demoReady ? app.notice : null;
  const slotName = (id: string) => {
    for (const v of views) {
      const slot = v.index.slotById.get(id);
      if (slot) return slotTitle(slot, config?.furniture.find((f) => f.key === slot.shelfKey), t);
    }
    return t("app.anotherCompartment");
  };
  const sheetLocation = shownOpen ? findLocation(views, shownOpen) : null;
  // Said aloud when a record is picked next to the map: one line, not the whole card (its tracklist included), and
  // not when the pick took focus to the card, whose heading says it.
  const pickedSummary = recordInSheet
    ? pickedLine(
        () =>
          recordSummary(
            recordInSheet,
            sheetLocation,
            sheetLocation ? config?.furniture.find((f) => f.key === sheetLocation.slot.shelfKey) : undefined,
            sheetLocation ? null : offMapReasons(views)(recordInSheet),
            tr,
          ),
        { nextToMap: wide, touring, cardFocused },
      )
    : "";
  const sortSettings = toSortSettings(config?.settings ?? { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 });
  // Started from scratch: no Discogs collection to mention.
  const fromScratch = data.collection?.source === "discogs" && isZeroStart(data.collection.discogs_username);
  const showSpreadHint = fromScratch && !!config && !spreadHintDone && suggestSpreading(data.records.length, views, sortSettings);
  /** The hint's button: Shelves & order, at the button that lays the map out again with the free space. */
  const goSpread = () => {
    markHintDone(spreadHint);
    setTab("setup");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const button = document.querySelector<HTMLElement>("[data-generate-map]");
        button?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
        button?.focus({ preventScroll: true });
      }),
    );
  };

  /**
   * Opens Shelves & order with room for a format: a shelf added ("add") or its
   * last shelf made bigger ("grow"), sized for its records plus the one
   * waiting, if any. It goes into the unsaved edits, on top of any already
   * there; pressed again on edits that already have it, the same shelf opens.
   */
  const openPrepared = (kind: "add" | "grow", media: ShelfMedia, chosen: ChosenRecord | null) => {
    if (!setupInitial) return;
    const record = chosen?.record ?? null;
    const n = data.records.filter((r) => groupOf(r) === media).length + (record ? 1 : 0);
    const again = edits ? preparedAlready(edits.config.furniture, savedConfig?.furniture ?? [], kind, media, n) : null;
    const waiting = { title: record?.title ?? null, releaseId: record?.discogs_release_id ?? null };
    if (again) setPrepared({ kind: again.kind, key: again.key, ...waiting });
    else {
      const base = edits?.config ?? setupInitial;
      const result = prepareShelves(base.furniture, kind, media, n, suggestedNames);
      setSetupDraft({ base: draftBase, config: { ...base, furniture: result.furniture }, removed: edits?.removed ?? [] });
      setPrepared({ kind: result.kind, key: result.key, ...waiting });
    }
    setPendingAdd(chosen);
    setAdding(false);
    setTab("setup");
  };
  /**
   * A record picked from the search, "Try:", or a neighbor in its card: its card, the outline on the map, and focus
   * on the card after a pick made with the keyboard (a neighbor's button goes with the card it was in).
   */
  const pick = (id: string, keyboard: boolean) => {
    setOpenRecord(id, keyboard);
    showFound(id);
    // Picked with Enter: the card's heading gets focus, instead of leaving the card dozens of Tabs away.
    if (keyboard) focusRecordCard();
  };
  /**
   * Closing the record card on a phone does what "Show on the map" does: its compartment, outlined, comes into
   * view, and focus goes to it rather than to the search (which would open the keyboard over the shelf). Not
   * while the tour shows its example record.
   */
  const closeRecordSheet = (id: string) => {
    setOpenRecord(null);
    if (!touring) showFound(id);
  };
  const tryRecords = (centered: boolean) => (
    <TryRecords artists={tryArtistList} onPick={pick} pickRandom={() => randomRecordId(placed)} centered={centered} />
  );

  /** Leaving Shelves & order without generating: the edits stay for later, but a record waiting for a shelf doesn't come back. */
  const leaveSetup = () => {
    setPendingAdd(null);
    setPrepared(null);
    setTab("map");
  };

  return (
    <div className="flex flex-col gap-4">
      {authUnavailable}
      {tourOffer}
      {tourWaiting}
      {touring && <TourOverlay steps={tourSteps} onEnd={endTour} onStep={setTourStep} />}
      {app.mode === "local" && (
        // One strip for the demo: right after it loads it also says what's on the shelves, and ✕ hides only that part.
        <Banner className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <span>{demoReady ? t("app.demoReadyHere", { ready: renderMsg(t, demoReady.msg) }) : t("app.demoBanner")}</span>
          <span className="flex items-center gap-1">
            {/* Without Clerk the button would do nothing (the notice above says why). */}
            {!app.authUnavailable && (
              <SignUpButton mode="modal" forceRedirectUrl="/app">
                {/* Signing up saves this demo: a collection asked for earlier (a closed sign-up) doesn't replace it. */}
                <button type="button" onClick={clearPendingImport} className={btnPrimarySm}>
                  {t("app.signUpToSave")}
                </button>
              </SignUpButton>
            )}
            {demoReady && (
              <button type="button" onClick={app.dismissNotice} aria-label={t("common.dismiss")} className={btnText}>
                ✕
              </button>
            )}
          </span>
        </Banner>
      )}
      {/* A collection started from scratch also syncs (to refresh its records' Discogs data), but quietly. */}
      {app.syncJob && !isZeroStart(app.syncJob.discogs_username) && (
        <Banner className="flex items-center gap-2">
          <span className="size-3 animate-spin rounded-full border-2 border-brass-light border-t-walnut" aria-hidden />
          {app.connection === "retrying"
            ? t("app.updatingRetrying")
            : app.syncJob.total_pages
              ? t("app.updatingPage", { page: Math.min(app.syncJob.next_page, app.syncJob.total_pages), pages: app.syncJob.total_pages })
              : t("app.updating")}
        </Banner>
      )}
      {app.notice && !demoReady && (
        <NoticeBar
          notice={app.notice}
          busy={app.busy}
          byId={byId}
          slotName={slotName}
          onDismiss={app.dismissNotice}
          onUndo={(notice) => {
            // "Map updated": the map before the recompute comes back.
            if (notice.undoLayout) return void app.undoLayout(notice.undoLayout);
            const undo = notice.undo;
            if (!undo) return;
            if (openRecord === undo.recordId) setOpenRecord(null);
            if (found === undo.recordId) showFound(null);
            void app.removeRecord(undo.recordId, undo.moves);
          }}
        />
      )}

      {!config ? (
        <div className="flex flex-col gap-3">
          <div>
            <h1 className="font-display text-brand text-ink">{t("app.buildTitle")}</h1>
            <p className="mt-1 text-sm text-muted">{data.records.length === 0 ? t("app.buildTextEmpty") : t("app.buildText", { count: data.records.length })}</p>
          </div>
          <SetupView
            app={app}
            initial={setupInitial!}
            edits={edits}
            onEdit={editSetup}
            dirty={dirty}
            records={data.records}
            onSaved={() => {
              setSetupDraft(null);
              setTab("map");
              // Keyboard focus goes with the user to the new map, instead of staying on a button that's gone.
              focusMapTab();
            }}
            onCancel={() => setSetupDraft(null)}
          />
          <CollectionPanel app={app} />
        </div>
      ) : (
        <>
          {/* The page's heading, for screen readers (the map's sections start at h2). */}
          <h1 className="sr-only">{t("meta.myShelf")}</h1>
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-pill border border-input-line bg-paper p-1 text-sm" role="group" aria-label={t("app.views")}>
            {(
              [
                ["map", t("app.tabMap")],
                ["setup", t("app.tabSetup")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-tour={id === "setup" ? "setup" : undefined}
                data-view-tab={id}
                aria-pressed={tab === id}
                onClick={() => (id === "map" ? leaveSetup() : setTab(id))}
                className={`inline-flex items-center gap-1.5 rounded-pill px-4 py-1.5 font-semibold ${hitArea} ${tab === id ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
              >
                {label}
                {/* Edits waiting in Shelves & order, seen from the map. */}
                {id === "setup" && dirty && tab !== "setup" && (
                  <>
                    <span aria-hidden className="size-2 rounded-full bg-mustard" />
                    <span className="sr-only">{t("app.unsavedMark")}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          </div>

          {tab === "setup" ? (
            <>
              <SetupView
                app={app}
                initial={config}
                edits={edits}
                onEdit={editSetup}
                dirty={dirty}
                records={data.records}
                prepared={prepared}
                onSaved={() => {
                  setSetupDraft(null);
                  setPrepared(null);
                  setTab("map");
                  // Records added one by one were just spread over the shelves: the hint about it has done its job.
                  if (fromScratch && data.records.length > 0) markHintDone(spreadHint);
                  // The record that was waiting for room opens again, ready to add; otherwise focus goes to the map.
                  if (pendingAddRef.current) setAdding(true);
                  else focusMapTab();
                }}
                onCancel={() => {
                  setSetupDraft(null);
                  leaveSetup();
                }}
              />
              <h2 className="mt-4 border-t border-divider/60 pt-6 font-display text-2xl text-ink">{t("app.toolsTitle")}</h2>
              <p className="-mt-2 text-sm text-muted">{t("app.toolsText")}</p>
              <SimulatorCard records={data.records} config={config} />
              <ShareCard
                signedIn={app.mode === "remote"}
                canSignUp={!app.authUnavailable}
                syncedAt={data.collection?.last_synced_at ?? null}
                onUpdate={app.syncNow}
                updating={!!app.syncJob}
              />
              <CollectionPanel app={app} />
            </>
          ) : (
            <div className="flex flex-col gap-4">
              <SearchRow
                records={data.records}
                views={views}
                config={config}
                locations={data.locations ?? []}
                onPick={pick}
                onAdd={() => setAdding(true)}
                // Phones show no empty card: what to try goes under the search until a record is chosen.
                below={!wide && !shownFound && !shownOpen && tryArtistList.length > 0 ? tryRecords(true) : undefined}
              />

              <p className="text-sm text-muted">{collectionSummary(t, data.records.length, config.settings)}</p>
              {data.records.length === 0 && (
                // Started from scratch: nothing on the shelf yet.
                <Banner className="flex flex-wrap items-center justify-between gap-2">
                  <span>{t("app.emptyShelf")}</span>
                  <button type="button" onClick={() => setAdding(true)} className={btnPrimarySm}>
                    {t("search.addNew")}
                  </button>
                </Banner>
              )}
              {showSpreadHint && (
                <Banner className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                  <span>{t("app.spreadHint")}</span>
                  <span className="flex items-center gap-1">
                    <button type="button" onClick={goSpread} className={btnPrimarySm}>
                      {t("app.spreadHintGo")}
                    </button>
                    <button type="button" onClick={() => markHintDone(spreadHint)} aria-label={t("common.dismiss")} className={btnText}>
                      ✕
                    </button>
                  </span>
                </Banner>
              )}
              {withoutShelf.map((o) => (
                <Banner key={o.media} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{t(o.media === "single" ? "app.singlesOff" : o.media === "cd" ? "app.cdsWithoutShelf" : "app.lpsWithoutShelf", { count: o.noShelf })}</span>
                  {/* Shelves & order opens with one added, sized for them, as from "Add a new record". */}
                  <button type="button" onClick={() => openPrepared("add", o.media, null)} className={`${btnPrimarySm} text-center max-sm:whitespace-normal`}>
                    {t(`add.addShelf.${o.media}`)}
                  </button>
                </Banner>
              ))}
              {(leftover > 0 || outsideSections.length > 0) && (
                <ul className="flex flex-col gap-1 text-sm">
                  {outsideSections.map((o) => (
                    <li key={o.media}>
                      <Banner tone="warning">{t(`builder.outsideSections.${o.media}`, { count: o.outsideSections, sections: sectionNames(o.sections, locale, list) })}</Banner>
                    </li>
                  ))}
                  {leftover > 0 && (
                    <li>
                      <Banner tone="warning">{t("app.leftover", { count: leftover })}</Banner>
                    </li>
                  )}
                </ul>
              )}

              <OutOfShelfPanel
                records={data.records}
                locations={data.locations ?? []}
                busy={app.busy}
                placeOf={(id) => {
                  const loc = findLocation(views, id);
                  return loc ? slotTitle(loc.slot, config.furniture.find((f) => f.key === loc.slot.shelfKey), t) : null;
                }}
                // Its row says it's back, where it was pressed: the map marks its spot without scrolling away from it.
                onPutBack={(id) =>
                  app.putBack(id).then((ok) => {
                    if (ok) showFound(id, false);
                    return ok;
                  })
                }
                onShow={(id) => {
                  setOpenRecord(id);
                  showFound(id);
                }}
              />
              <p role="status" className="sr-only">
                {pickedSummary}
              </p>
              <div className={wide ? "grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start gap-[22px]" : ""}>
                <MapView
                  config={config}
                  views={views}
                  byId={byId}
                  foundId={shownFound}
                  foundSlot={shownFound ? (findLocation(views, shownFound)?.slot.id ?? null) : null}
                  onOpen={(slot) => setOpenSlot(slot)}
                  flashSlot={flashSlot}
                  railFor={(view) => (
                    <BrassRail
                      view={view}
                      settings={sortSettings}
                      foundId={shownFound && view.index.positionOf.has(shownFound) ? shownFound : null}
                      onJump={jumpTo}
                      onPick={(id) => {
                        setOpenRecord(id);
                        showFound(id);
                      }}
                    />
                  )}
                />
                {wide && (
                  // Escape in the card goes back to the search.
                  <aside
                    className="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-card"
                    data-tour="record"
                    onKeyDown={(e) => {
                      if (e.key !== "Escape" || e.defaultPrevented) return;
                      e.preventDefault();
                      focusSearch();
                    }}
                  >
                    {recordInSheet ? (
                      <RecordCard
                        key={recordInSheet.id}
                        record={recordInSheet}
                        location={sheetLocation}
                        views={views}
                        config={config}
                        byId={byId}
                        onPickRecord={pick}
                        onShowOnMap={() => showFound(recordInSheet.id)}
                        locations={data.locations ?? []}
                        busy={app.busy}
                        onTakeOut={(name) => app.takeOut(recordInSheet.id, name).then(Boolean)}
                        // The card says it's back, where it was pressed: the map marks its spot without scrolling the card away.
                        onPutBack={() =>
                          app.putBack(recordInSheet.id).then((ok) => {
                            if (ok) showFound(recordInSheet.id, false);
                            return ok;
                          })
                        }
                        onRemove={() => void removeOpen(recordInSheet.id)}
                        fromScratch={fromScratch}
                      />
                    ) : (
                      <RecordCardEmpty tryRecords={tryRecords(false)} />
                    )}
                  </aside>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {openSlot && config && (
        <CompartmentSheet
          slot={openSlot}
          view={views.find((v) => v.media === openSlot.media)!}
          config={config}
          byId={byId}
          highlightId={lastRecord}
          onClose={() => setOpenSlot(null)}
          onPickRecord={(id, keyboard) => {
            setOpenSlot(null);
            setOpenRecord(id, keyboard);
            // Same as a search: the outline, the rail marker, and the mustard follow the record.
            showFound(id);
            if (keyboard) focusRecordCard();
          }}
        />
      )}

      {recordInSheet && config && !wide && (
        <Sheet
          bare
          title={recordInSheet.title}
          labelledBy={recordCardLabelledBy("record-sheet-title")}
          onClose={() => closeRecordSheet(recordInSheet.id)}
          focusAfter={() => (touring ? null : slotButton(sheetLocation?.slot.id))}
        >
          <RecordCard
            key={recordInSheet.id}
            headingId="record-sheet-title"
            record={recordInSheet}
            location={sheetLocation}
            views={views}
            config={config}
            byId={byId}
            onClose={() => closeRecordSheet(recordInSheet.id)}
            onPickRecord={pick}
            onShowOnMap={() => {
              setOpenRecord(null);
              setTab("map");
              showFound(recordInSheet.id);
            }}
            locations={data.locations ?? []}
            busy={app.busy}
            onTakeOut={(name) => app.takeOut(recordInSheet.id, name).then(Boolean)}
            onRemove={() => void removeOpen(recordInSheet.id)}
            fromScratch={fromScratch}
            // The sheet stays open, saying it's back where it was pressed; the map behind it marks its spot.
            onPutBack={() =>
              app.putBack(recordInSheet.id).then((ok) => {
                if (ok) showFound(recordInSheet.id, false);
                return ok;
              })
            }
          />
        </Sheet>
      )}

      {adding && config && (
        <AddRecord
          app={app}
          config={config}
          byId={byId}
          initial={pendingAdd}
          onClose={(lastAdded) => {
            setAdding(false);
            setPendingAdd(null);
            // The last record added is marked on the map; on larger screens its card fills the column too (on phones a sheet would cover the map).
            if (lastAdded) {
              showFound(lastAdded);
              if (wide) setOpenRecord(lastAdded);
            }
          }}
          onAddShelf={(media, chosen) => openPrepared("add", media, chosen)}
          onGrowShelf={(media, chosen) => openPrepared("grow", media, chosen)}
          onShowRecord={(id, slotId) => {
            setAdding(false);
            setPendingAdd(null);
            void slotId;
            showFound(id);
            setOpenRecord(id);
          }}
        />
      )}
    </div>
  );
}

function NoticeBar({
  notice,
  busy,
  byId,
  slotName,
  onDismiss,
  onUndo,
}: {
  notice: Notice;
  busy: boolean;
  byId: Map<string, StoredRecord>;
  slotName: (id: string) => string;
  onDismiss: () => void;
  onUndo: (notice: Notice) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // The notice's ✕ stays while one notice gives way to the next: focus goes there when Undo goes away, and to the
  // view's tab under the notices when the notice goes too.
  const dismiss = useRef<HTMLButtonElement>(null);
  const viewTab = () => document.querySelector<HTMLElement>('[data-view-tab][aria-pressed="true"]');
  const undo = !!(notice.undo || notice.undoLayout);
  const moves = notice.moves ?? [];
  // A single move is said right away; only a list waits behind "See the moves".
  const list = moves.length > 1;
  const actions = undo || list;
  // A title or a move's record in view is Discogs data: "Data provided by Discogs" goes with it, linking to its release when it's only one.
  const named = noticeReleases(notice, (id) => byId.get(id)?.discogs_release_id, open && list);
  return (
    <Banner tone={notice.tone === "warning" ? "warning" : "info"}>
      {/* The message and ✕ on one line; on phones the actions go under the message instead of squeezing it into a narrow column.
          Without actions there's no column for them, so the ✕ sits right after the message's column on every screen. */}
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5 ${actions ? "sm:grid-cols-[minmax(0,1fr)_auto_auto]" : ""}`}>
        <div className="col-start-1 row-start-1">
          <p>{renderMsg(t, notice.msg)}</p>
          {moves.length === 1 && <SingleMove move={moves[0]!} byId={byId} slotName={slotName} className="mt-0.5 text-ink" />}
          {named.length > 0 && <DiscogsAttribution href={attributionHref(named)} className="mt-0.5 inline-block" />}
          {notice.also && <p className="mt-2">{renderMsg(t, notice.also)}</p>}
        </div>
        {actions && (
          <div className="col-span-2 row-start-2 -ml-2 flex flex-wrap gap-1 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:ml-0">
            {undo && (
              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  // Waiting for the save, then gone: focus stays in the notice, which then says what Undo did.
                  passFocus(e.currentTarget, () => dismiss.current, viewTab);
                  onUndo(notice);
                }}
                className={btnText}
              >
                {t("app.undo")}
              </button>
            )}
            {list && (
              <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={btnText}>
                {open ? t("app.hideMoves") : t("app.seeMoves")}
              </button>
            )}
          </div>
        )}
        <button
          ref={dismiss}
          type="button"
          onClick={(e) => {
            // The next notice waiting, if any, takes this one's place, ✕ included; otherwise focus goes to the view's tab.
            passFocus(e.currentTarget, () => dismiss.current, viewTab);
            onDismiss();
          }}
          aria-label={t("common.dismiss")}
          className={`${btnText} col-start-2 row-start-1 ${actions ? "sm:col-start-3" : ""}`}
        >
          ✕
        </button>
      </div>
      {open && list && <MoveList moves={moves} byId={byId} slotName={slotName} className="mt-2 text-ink" />}
    </Banner>
  );
}

