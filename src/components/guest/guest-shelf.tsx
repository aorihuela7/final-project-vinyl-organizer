"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Slot } from "@/lib/layout";
import { buildViews, mediaInShelfOrder, offMapReasons, toSortSettings } from "@/lib/shelf/model";
import { randomRecordId, tryArtists } from "@/lib/try-records";
import { pickedLine, recordSummary } from "@/lib/shelf/describe";
import { localizeShelfNames } from "@/lib/shelf/localize";
import { loadSharedShelf, type SharedShelf } from "@/lib/store/shared";
import { APP_NAME } from "@/lib/config";
import { FRESHNESS_CHECK_MS, isStale } from "@/lib/freshness";
import { scrollBehavior } from "@/lib/motion";
import { START_TOUR_EVENT, tourSelection, type TourStepId } from "@/lib/tour";
import { useI18n } from "@/i18n/client";
import { Banner, card } from "../ui";
import { BrassRail } from "../app/brass-rail";
import { CompartmentSheet } from "../app/compartment-sheet";
import { focusRecordCard, focusSearch, jumpToSlot, slotButton } from "../app/map-focus";
import { MapView } from "../app/map-view";
import { RecordCard, RecordCardEmpty, findLocation, recordCardLabelledBy } from "../app/record-details";
import { SearchPanel } from "../app/search-panel";
import { Sheet } from "../app/sheet";
import { TourOverlay, useTourSteps } from "../app/tour";
import { TryRecords } from "../app/try-records";
import { useMediaQuery } from "../app/use-media-query";

type State = { status: "loading" } | { status: "missing" } | { status: "stale" } | { status: "error" } | { status: "ready"; shelf: SharedShelf };

/**
 * A shelf shared by its owner, read-only and without an account: the map,
 * search, the record card (where it is, its neighbors), and the compartments.
 * Nothing can be changed from here.
 */
export function GuestShelf({ token }: { token: string }) {
  const tr = useI18n();
  const { t, locale } = tr;
  const [state, setState] = useState<State>({ status: "loading" });
  const [found, setFound] = useState<string | null>(null);
  const [openRecord, setOpenRecordState] = useState<string | null>(null);
  // The record just opened took focus to its card's heading (picked with the keyboard), which says it: the live line doesn't.
  const [cardFocused, setCardFocused] = useState(false);
  const setOpenRecord = (id: string | null, focusesCard = false) => {
    setOpenRecordState(id);
    setCardFocused(focusesCard);
  };
  const [openSlot, setOpenSlot] = useState<Slot | null>(null);
  const wide = useMediaQuery("(min-width: 900px)");

  // Loaded when the page opens, and again while it stays open (when it comes back into view, gets focus, or
  // every few minutes): guests see the owner's changes, and the shelf hides once its data is six hours old.
  useEffect(() => {
    let alive = true;
    let lastLoad = 0;
    const load = (first: boolean) => {
      lastLoad = Date.now();
      loadSharedShelf(token)
        .then((shelf) => {
          if (!alive) return;
          if (!shelf) return setState({ status: "missing" });
          // Discogs data is shown only if it's no more than six hours old (the database checks it too).
          if (shelf.stale) return setState({ status: "stale" });
          if (!shelf.config) return setState({ status: "missing" });
          setState(isStale(shelf.lastSyncedAt) ? { status: "stale" } : { status: "ready", shelf });
        })
        .catch(() => {
          if (!alive) return;
          // A failed check keeps the shelf on screen while it's still fresh.
          setState((s) => (first || s.status !== "ready" ? { status: "error" } : isStale(s.shelf.lastSyncedAt) ? { status: "stale" } : s));
        });
    };
    load(true);
    const check = () => {
      if (document.visibilityState !== "visible") return;
      // Six hours old already: hide it at once, before asking again.
      setState((s) => (s.status === "ready" && isStale(s.shelf.lastSyncedAt) ? { status: "stale" } : s));
      if (Date.now() - lastLoad >= 30_000) load(false);
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    const timer = setInterval(check, FRESHNESS_CHECK_MS);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      clearInterval(timer);
    };
  }, [token]);

  const shelf = state.status === "ready" ? state.shelf : null;
  // Automatic shelf names in the guest's language.
  const shownConfig = useMemo(() => (shelf?.config ? localizeShelfNames(shelf.config, locale) : null), [shelf, locale]);
  const views = useMemo(() => (shelf && shownConfig ? buildViews(shelf.records, shownConfig, shelf.placement) : []), [shelf, shownConfig]);
  const byId = useMemo(() => new Map((shelf?.records ?? []).map((r) => [r.id, r])), [shelf]);
  // The records on the map in shelf order: "Try:" offers the artists with the most of them.
  const placed = useMemo(
    () => (shownConfig ? mediaInShelfOrder(shownConfig.furniture).flatMap((media) => views.find((v) => v.media === media)?.index.sorted ?? []) : []),
    [shownConfig, views],
  );
  const tryArtistList = useMemo(() => tryArtists(placed), [placed]);

  const showFound = useCallback((id: string) => {
    setFound(id);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.querySelector('[data-map] [data-found="true"]')?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
      }),
    );
  }, []);

  // Help in the header never leaves the shelf: it runs a short tour here (once the shelf has loaded),
  // or, when there's no shelf to show, says a few words about shared shelves.
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const onHelp = () => setHelp(true);
    window.addEventListener(START_TOUR_EVENT, onHelp);
    return () => window.removeEventListener(START_TOUR_EVENT, onHelp);
  }, []);
  const { steps: tourSteps, sample } = useTourSteps("guest", views, shownConfig, wide);
  // While the tour runs, the map shows its example record; the guest's own pick comes back when it ends.
  const [tourStep, setTourStep] = useState<TourStepId | null>(null);
  const touring = help && state.status === "ready";
  const tourView = touring ? tourSelection(tourStep, sample?.id ?? null) : null;
  const shownFound = tourView ? tourView.found : found;
  const shownOpen = tourView ? tourView.open : openRecord;
  const endTour = () => {
    setTourStep(null);
    setHelp(false);
  };

  if (state.status !== "ready" || !shelf?.config) {
    const message =
      state.status === "loading" ? t("guest.loading") : state.status === "missing" ? t("guest.missing") : state.status === "stale" ? t("guest.stale", { app: APP_NAME }) : t("guest.error");
    return (
      <>
        <div className={`${card} mx-auto flex max-w-md flex-col gap-2 p-5`} role={state.status === "loading" ? "status" : "alert"}>
          <h1 className="font-display text-lg text-ink">{t("guest.title")}</h1>
          <p className="text-sm text-muted">{message}</p>
        </div>
        {/* While it loads, the tour waits for the shelf. */}
        {help && state.status !== "loading" && (
          <Sheet title={t("guest.helpTitle")} labelledBy="guest-help-title" onClose={() => setHelp(false)}>
            <p className="text-ink">{t("guest.helpText")}</p>
          </Sheet>
        )}
      </>
    );
  }

  const config = shownConfig ?? shelf.config;
  const record = shownOpen ? byId.get(shownOpen) : undefined;
  /** A record picked from the search or "Try:": its card and the outline on the map. */
  const pick = (id: string, keyboard: boolean) => {
    setOpenRecord(id, keyboard);
    showFound(id);
    if (keyboard) focusRecordCard();
  };
  const tryRow = tryArtistList.length > 0 ? <TryRecords artists={tryArtistList} onPick={pick} pickRandom={() => randomRecordId(placed)} /> : null;
  const location = shownOpen ? findLocation(views, shownOpen) : null;
  // Closing the card on a phone does what "Show on the map" does: the outlined compartment comes into view, with focus.
  const closeSheet = (id: string) => {
    setOpenRecord(null);
    if (!touring) showFound(id);
  };
  const card_ = record ? (
    <RecordCard
      key={record.id}
      record={record}
      location={location}
      views={views}
      config={config}
      byId={byId}
      locations={shelf.locations}
      onClose={wide ? undefined : () => closeSheet(record.id)}
      headingId={wide ? "record-card-title" : "record-sheet-title"}
      // A neighbor picked: as from the search, focus on the new card's heading after Enter (the button pressed went with the old card).
      onPickRecord={pick}
      onShowOnMap={() => {
        if (!wide) setOpenRecord(null);
        showFound(record.id);
      }}
    />
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      {touring && <TourOverlay steps={tourSteps} onEnd={endTour} onStep={setTourStep} />}
      <div>
        <h1 className="font-display text-brand text-ink">{t("guest.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("guest.intro")}</p>
      </div>
      <Banner>{t("guest.readOnly")}</Banner>
      <div data-tour="search">
        <SearchPanel
          records={shelf.records}
          views={views}
          config={config}
          locations={shelf.locations}
          // It's the owner's collection, not the guest's.
          placeholder={t("guest.searchPlaceholder")}
          onPick={pick}
        />
        {/* Phones show no empty card: what to try goes under the search until a record is chosen. */}
        {!wide && !shownFound && !shownOpen && tryRow && <div className="mt-3">{tryRow}</div>}
      </div>
      {/* Said aloud when a record is picked next to the map: one line, not the whole card, and not when the pick took
          focus to the card, whose heading says it. */}
      <p role="status" className="sr-only">
        {record
          ? pickedLine(
              () => recordSummary(record, location, location ? config.furniture.find((f) => f.key === location.slot.shelfKey) : undefined, location ? null : offMapReasons(views)(record), tr),
              { nextToMap: wide, touring, cardFocused },
            )
          : ""}
      </p>
      <div className={wide ? "grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start gap-[22px]" : ""}>
        <MapView
          config={config}
          views={views}
          byId={byId}
          foundId={shownFound}
          foundSlot={shownFound ? (findLocation(views, shownFound)?.slot.id ?? null) : null}
          onOpen={(slot) => setOpenSlot(slot)}
          railFor={(view) => (
            <BrassRail
              view={view}
              settings={toSortSettings(config.settings)}
              foundId={shownFound && view.index.positionOf.has(shownFound) ? shownFound : null}
              onJump={jumpToSlot}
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
            {card_ ?? <RecordCardEmpty tryRecords={tryRow} />}
          </aside>
        )}
      </div>
      {!wide && card_ && (
        <Sheet
          bare
          title={record!.title}
          labelledBy={recordCardLabelledBy("record-sheet-title")}
          onClose={() => closeSheet(record!.id)}
          focusAfter={() => (touring ? null : slotButton(location?.slot.id))}
        >
          {card_}
        </Sheet>
      )}
      {openSlot && (
        <CompartmentSheet
          slot={openSlot}
          view={views.find((v) => v.media === openSlot.media)!}
          config={config}
          byId={byId}
          highlightId={found}
          onClose={() => setOpenSlot(null)}
          onPickRecord={(id, keyboard) => {
            setOpenSlot(null);
            setOpenRecord(id, keyboard);
            showFound(id);
            if (keyboard) focusRecordCard();
          }}
        />
      )}
    </div>
  );
}
