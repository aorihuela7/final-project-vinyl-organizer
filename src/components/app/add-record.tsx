"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { recordOfSearchResult, releaseUrl, type RecordInput, type SearchResult } from "@/lib/discogs/map";
import { buildIndex, displayArtist, locate, type Move, type ShelfMedia } from "@/lib/layout";
import { formatLine, slotTitle } from "@/lib/shelf/describe";
import { findOwnedCopy } from "@/lib/shelf/owned-copy";
import { addedLine, pushedOffNamed, summarizeInsert, type InsertSummary } from "@/lib/shelf/insert-summary";
import { attributionHref } from "@/lib/discogs/attribution";
import { isZeroStart } from "@/lib/config";
import { drawnRecord, toLayoutRecord, toSortSettings, type ShelfConfig, type StoredRecord } from "@/lib/shelf/model";
import { CD_ROW_ASPECT } from "@/lib/shelf/templates";
import { useI18n } from "@/i18n/client";
import { msg, renderMsg, type Msg } from "@/i18n/core";
import { ApiError, apiError, errorReason, retryDelay } from "@/lib/errors";
import { freshEnoughToStore, isStale, shownUntil } from "@/lib/freshness";
import { Banner, btnPrimary, btnSecondary, btnSecondarySm, btnText, hitArea, input } from "../ui";
import { CompartmentDrawing } from "./compartment-drawing";
import { Cover } from "./cover";
import { DiscogsAttribution } from "./discogs-attribution";
import { MoveList } from "./move-list";
import { Sheet } from "./sheet";
import { passFocus } from "./pass-focus";
import { useDeadline } from "./use-deadline";
import type { ShelfApp } from "./use-shelf-app";

/**
 * A record chosen to add: when its data came from Discogs (it's stored with that time), and until when it may stay
 * on screen (by this device's clock: six hours after Discogs sent it).
 */
export type ChosenRecord = { record: RecordInput; fetchedAt: string | null; shownUntil: number };

type Props = {
  app: ShelfApp;
  config: ShelfConfig;
  byId: Map<string, StoredRecord>;
  /** Closed: with the last record added while it was open, if it's still in the collection. */
  onClose: (lastAdded: string | null) => void;
  /** Closes it and opens a record's card. */
  onShowRecord: (id: string, slotId: string | null) => void;
  /** No shelf for this record's format yet: go build one. */
  onAddShelf?: (media: ShelfMedia, chosen: ChosenRecord) => void;
  /** Every shelf for this record's format is full: go make one bigger. */
  onGrowShelf?: (media: ShelfMedia, chosen: ChosenRecord) => void;
  /** Opens with this record already chosen (back from building its shelf). */
  initial?: ChosenRecord | null;
};

function Step({
  n,
  title,
  children,
  muted = false,
  headingRef,
}: {
  n: number;
  title: string;
  children?: React.ReactNode;
  muted?: boolean;
  /** Focus can be moved to the heading (it says where the chosen record goes). */
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  return (
    // An inactive step greys only its number and title: its buttons and notes keep their contrast.
    <section className="flex flex-col gap-2">
      <h3 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={`flex items-baseline gap-2 font-display text-lg ${muted ? "text-muted" : "text-ink"}`}>
        <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-pill font-sans text-xs font-semibold text-paper ${muted ? "bg-muted" : "bg-ink"}`}>
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * One Discogs search: the text it was for, where it stands, what it found, when Discogs answered (`at`, by the
 * server's clock, as the route says; never this device's, which may be off), and until when its results may stay on
 * screen (`until`, by this device's clock).
 */
type Search = { q: string; status: "loading" | "done" | "error"; results: SearchResult[]; error: Msg | null; at?: string | null; until?: number };

/** A release from the route, and when its copy came from Discogs (by the server's clock; null when it doesn't say). */
async function fetchRelease(id: number): Promise<ChosenRecord> {
  const res = await fetch(`/api/discogs/release?id=${id}`);
  if (!res.ok) throw await apiError(res);
  const json = (await res.json()) as { record?: RecordInput; fetchedAt?: string };
  if (!json.record) throw new Error("No record in the answer.");
  const fetchedAt = json.fetchedAt ?? null;
  return { record: json.record, fetchedAt, shownUntil: shownUntil(fetchedAt, res.headers.get("date"), Date.now()) };
}

/**
 * The record just added, while the dialog stays open for the next one: where it went, what Undo puts back, and until
 * when its line may stay on screen (its title came with the copy it was added from).
 */
type Added = { record: StoredRecord; target: string | null; moves: Move[]; summary: InsertSummary | null; undone: boolean; until: number };

/**
 * "Add a new record": find it on Discogs, see where it goes (the compartment,
 * the records on each side, and what has to move), then add it. The dialog
 * stays open after adding, with a line saying where the record went (Undo,
 * Show it) above an empty search, so entering many records takes few steps.
 */
export function AddRecord({ app, config, byId, onClose, onShowRecord, onAddShelf, onGrowShelf, initial = null }: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const q = query.trim();
  const [search, setSearch] = useState<Search | null>(null);
  // "Try again" after a failed search runs it again with the same text.
  const [attempt, setAttempt] = useState(0);
  // Back from building its shelf with a record whose copy is more than six hours old: it isn't shown (a note asks to search again).
  const [initialShown] = useState(() => !!initial && Date.now() < initial.shownUntil);
  const [chosen, setChosen] = useState<RecordInput | null>(initialShown && initial ? initial.record : null);
  // When the chosen record's data came from Discogs (it's stored with that time), and until when it may stay on screen.
  const [chosenAt, setChosenAt] = useState<string | null>(initialShown && initial ? initial.fetchedAt : null);
  const [chosenUntil, setChosenUntil] = useState<number | null>(initialShown && initial ? initial.shownUntil : null);
  // What Discogs sent was cleared, six hours after it came: the line under the field asks to search again, until something is typed.
  const [expired, setExpired] = useState(!!initial && !initialShown);
  // Fetching the chosen record again before adding it (its copy got too old to store).
  const [refetching, setRefetching] = useState(false);
  const [refetchFailed, setRefetchFailed] = useState(false);
  // The result it was chosen from: its country and catalog number are shown, never stored.
  const [picked, setPicked] = useState<SearchResult | null>(null);
  // The release being fetched after a result was chosen.
  const [loadingRelease, setLoadingRelease] = useState<number | null>(null);
  const [releaseError, setReleaseError] = useState<Msg | null>(null);
  // After choosing, focus goes to the heading that says where the record goes.
  const whereHeading = useRef<HTMLHeadingElement>(null);
  const focusWhere = useRef(false);
  // The last record added, and every record added while the dialog is open (oldest first).
  const [added, setAdded] = useState<Added | null>(null);
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const [showMoves, setShowMoves] = useState(false);
  const addedLineRef = useRef<HTMLDivElement>(null);
  // Where focus goes when Undo goes away: the search, ready for the next record, or the line that says it's undone.
  const searchField = useRef<HTMLInputElement>(null);
  const addedLineText = useRef<HTMLParagraphElement>(null);
  // Adding failed: said here too, since the notice with the reason is behind the dialog.
  const [addFailed, setAddFailed] = useState(false);

  // Debounced search through our server route (the Discogs token never reaches the browser).
  // Only new text (or "Try again") searches: back from a chosen record ("Pick another"), the same list is still there.
  useEffect(() => {
    if (q.length < 2) return;
    const controller = new AbortController();
    let retried = false;
    const run = async () => {
      // The results on screen stay, with the time Discogs sent them.
      setSearch((s) => ({ q, status: "loading", results: s?.results ?? [], error: null, at: s?.at, until: s?.until }));
      try {
        const res = await fetch(`/api/discogs/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        if (!res.ok) throw await apiError(res);
        const json = (await res.json()) as { results?: SearchResult[]; fetchedAt?: string };
        const at = json.fetchedAt ?? null;
        // Only what goes on a shelf (LPs, singles, CDs): cassettes and other formats are ignored.
        const results = (json.results ?? []).filter((r) => r.format_group !== "other");
        setSearch({ q, status: "done", results, error: null, at, until: shownUntil(at, res.headers.get("date"), Date.now()) });
      } catch (err) {
        if (controller.signal.aborted) return;
        // Too many searches at once (a busy fair): wait as long as the server says, then try once more on its own.
        if (err instanceof ApiError && err.status === 429 && !retried) {
          retried = true;
          setSearch((s) => ({ q, status: "loading", results: s?.results ?? [], error: msg("errors.tooManySearchesRetrying"), at: s?.at, until: s?.until }));
          timer = setTimeout(() => void run(), retryDelay(err, 3000, 1000, 15_000));
          return;
        }
        console.error(err);
        const error = err instanceof ApiError && err.status === 429 ? msg("errors.tooManySearches") : errorReason(err, msg("add.searchFailed"));
        setSearch({ q, status: "error", results: [], error });
      }
    };
    let timer = setTimeout(() => void run(), 450);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [q, attempt]);

  // The search for the text in the field (a search for older text, cut short by typing, says nothing).
  const current = search?.q === q ? search : null;
  const searching = current?.status === "loading";
  const searchError = current?.error ?? null;
  // The latest results stay on screen while newer text is searched.
  const results = q.length >= 2 ? (search?.results ?? []) : [];
  // The line under the field, always there so a screen reader hears it change (a line put in already holding its
  // text may not be read out): searching, then how many releases came back (heard, not seen: the list shows them)
  // or that none did.
  const status: { text: string; shown: boolean } | null = expired
    ? { text: t("add.expired"), shown: true }
    : searchError?.key === "errors.tooManySearchesRetrying"
      ? { text: renderMsg(t, searchError), shown: true }
      : searching && !searchError
        ? { text: t("add.searching"), shown: true }
        : current?.status === "done"
          ? current.results.length === 0
            ? { text: t("add.noResults"), shown: true }
            : { text: t("search.count", { count: current.results.length }), shown: false }
          : null;

  async function choose(result: SearchResult) {
    setLoadingRelease(result.discogs_release_id);
    setExpired(false);
    setReleaseError(null);
    setAddFailed(false);
    setRefetchFailed(false);
    try {
      const release = await fetchRelease(result.discogs_release_id);
      setChosen(release.record);
      setChosenAt(release.fetchedAt);
      setChosenUntil(release.shownUntil);
    } catch (err) {
      // Fall back to the search result, which has the basics (without what's only shown), as of the search. Without
      // the server's time for it, Add fetches the release again, and refuses if that fails.
      console.error(err);
      setChosen(recordOfSearchResult(result));
      setChosenAt(search?.at ?? null);
      setChosenUntil(search?.until ?? 0);
      setReleaseError(errorReason(err, msg("add.releaseFailed")));
    } finally {
      setLoadingRelease(null);
    }
    setPicked(result);
    focusWhere.current = true;
  }

  useEffect(() => {
    if (!chosen || !focusWhere.current) return;
    focusWhere.current = false;
    whereHeading.current?.focus();
  }, [chosen]);

  async function add() {
    if (!chosen) return;
    setAddFailed(false);
    setRefetchFailed(false);
    let record = chosen;
    let fetchedAt = chosenAt;
    let until = chosenUntil ?? 0;
    // Stored with the time its data came from Discogs: a copy more than a few minutes old (the dialog stayed open,
    // or a shelf was built meanwhile) is fetched again first, so the record isn't older than it says.
    if (!freshEnoughToStore(fetchedAt)) {
      setRefetching(true);
      try {
        ({ record, fetchedAt, shownUntil: until } = await fetchRelease(chosen.discogs_release_id));
        setChosen(record);
        setChosenAt(fetchedAt);
        setChosenUntil(until);
        // The full release now, not the search result's data.
        setReleaseError(null);
      } catch (err) {
        console.error(err);
        // Not fresh, but still fine to show: it's stored as old as it is, and the next sync refreshes it in time.
        // Older than that, it can't be kept at all.
        if (isStale(fetchedAt)) return setRefetchFailed(true);
      } finally {
        setRefetching(false);
      }
    }
    const result = await app.addRecord(record, fetchedAt);
    if (!result) return setAddFailed(true);
    const insert = result.preview;
    setAdded({ record: result.stored, target: insert?.target ?? null, moves: insert?.moves ?? [], summary: insert ? summarizeInsert(insert, result.stored.id) : null, undone: false, until });
    setAddedIds((ids) => [...ids, result.stored.id]);
    setShowMoves(false);
    setExpired(false);
    // Ready for the next one: the search comes back empty (no results from the last one), and its field takes focus (autoFocus).
    setChosen(null);
    setChosenAt(null);
    setChosenUntil(null);
    setPicked(null);
    setReleaseError(null);
    setQuery("");
    setSearch(null);
  }

  async function undo(button: HTMLElement) {
    if (!added) return;
    // It waits for the save, then goes: focus stays in the dialog (the line above says what Undo did).
    passFocus(button, () => searchField.current, () => addedLineText.current);
    if (await app.removeRecord(added.record.id, added.moves)) setAdded({ ...added, undone: true });
  }

  // The line about the record just added stays in view above the empty search.
  useEffect(() => {
    if (added) addedLineRef.current?.scrollIntoView({ block: "nearest" });
  }, [added]);

  // Nothing from Discogs stays on screen more than six hours after Discogs sent it (a dialog left open overnight, or
  // a record that waited while its shelf was built): the results and the chosen record go, and the line under the
  // field asks to search again; the line about the record just added goes too.
  // (A search that found nothing showed nothing from Discogs.)
  const resultsUntil = search?.results.length ? search.until : undefined;
  const deadline = Math.min(resultsUntil ?? Infinity, chosen ? (chosenUntil ?? Infinity) : Infinity, added?.until ?? Infinity);
  useDeadline(Number.isFinite(deadline) ? deadline : null, () => {
    const now = Date.now();
    let cleared = false;
    if (resultsUntil !== undefined && now >= resultsUntil) {
      setSearch(null);
      setQuery("");
      cleared = true;
    }
    if (chosen && chosenUntil !== null && now >= chosenUntil) {
      setChosen(null);
      setChosenAt(null);
      setChosenUntil(null);
      setPicked(null);
      setReleaseError(null);
      setRefetchFailed(false);
      setAddFailed(false);
      cleared = true;
    }
    if (added && now >= added.until) {
      setAdded(null);
      setShowMoves(false);
    }
    if (cleared) setExpired(true);
  });

  // Closing shows the last record added that's still in the collection.
  const close = () => onClose(addedIds.findLast((id) => byId.has(id)) ?? null);

  const { previewInsert } = app;
  const preview = useMemo(() => (chosen ? previewInsert(chosen) : null), [chosen, previewInsert]);
  // Records that adding would push off the shelves (never the new one), and whether the new one finds no room or pushes others out.
  const pushedOff = preview?.media ? preview.overflow.filter((id) => id !== preview.record.id) : [];
  const noRoom = !!preview?.media && (!preview.target || pushedOff.length > 0);

  const placed = useMemo(() => {
    if (!preview || !preview.media || !preview.target) return null;
    const media = preview.media;
    const view = app.views.find((v) => v.media === media);
    if (!view) return null;
    const group = (app.data?.records ?? []).filter((r) => preview.placement.has(r.id) && view.index.positionOf.has(r.id));
    const index = buildIndex([...group, preview.record].map(toLayoutRecord), preview.placement, view.index.slots, toSortSettings(config.settings));
    const location = locate(index, preview.record.id);
    if (!location) return null;
    const inSlot = index.bySlot.get(location.slot.id) ?? [];
    // Drawn as on the map: double albums and box sets as wide as their discs (thickness by format), records taken out hollow.
    const stored = new Map([...group, preview.record].map((r) => [r.id, r] as const));
    const drawing = inSlot.map((r) => drawnRecord(r.id, stored.get(r.id), media, config.settings.thicknessByFormat));
    return { location, drawing };
  }, [preview, app.views, app.data?.records, config.settings]);

  const byIdWithNew = useMemo(() => {
    if (!preview) return byId;
    const m = new Map(byId);
    m.set(preview.record.id, preview.record);
    return m;
  }, [byId, preview]);

  // A copy already in the collection, of this release or another edition (a second copy is fine, but usually it's a mistake).
  const already = useMemo(() => {
    if (!chosen || !app.data) return null;
    const owned = findOwnedCopy(app.data.records, chosen);
    return owned ? { ...owned, slot: app.data.placement.get(owned.record.id) ?? null } : null;
  }, [chosen, app.data]);
  // Started from scratch: no Discogs collection to mention.
  const scratch = app.data?.collection?.source === "discogs" && isZeroStart(app.data.collection.discogs_username);

  const slotName = (id: string) => {
    for (const v of app.views) {
      const s = v.index.slotById.get(id);
      if (s) return slotTitle(s, config.furniture.find((f) => f.key === s.shelfKey), t);
    }
    return t("app.anotherCompartment");
  };
  const neighbor = (id: string | undefined) => {
    const r = id ? byIdWithNew.get(id) : undefined;
    return r ? t("add.neighbor", { title: r.title, artist: displayArtist(r.artist) }) : "";
  };

  const goesIn = placed ? t("add.goesIn", { place: slotName(placed.location.slot.id) }) : null;
  const between = (() => {
    if (!placed) return null;
    const left = neighbor(placed.location.before.at(-1)?.record.id);
    const right = neighbor(placed.location.after[0]?.record.id);
    if (left && right) return t("add.between", { left, right });
    if (left) return t("add.after", { left });
    if (right) return t("add.before", { right });
    return null;
  })();

  // The record card's wide crop of the compartment, at full width (a row of CDs is already wider than that).
  const aspect = placed?.location.slot.media === "cd" ? CD_ROW_ASPECT : 1.6;
  const groupLabel = chosen ? t(`mediaShort.${chosen.format_group === "other" ? "lp" : chosen.format_group}`) : "";

  const addedText = added
    ? added.undone
      ? t("notices.undone", { title: added.record.title })
      : addedLine(added.summary, added.record.title, added.target ? slotName(added.target) : null, (id) => byId.get(id)?.title ?? "")
          .map((m) => renderMsg(t, m))
          .join(" ")
    : null;
  // What the line names from Discogs (the record added, the one it pushed off, the moves when they're shown), for the link under it.
  const addedReleases = (() => {
    if (!added) return [];
    if (added.undone) return [added.record.discogs_release_id];
    const releaseOf = (id: string | null) => (id ? byId.get(id)?.discogs_release_id : undefined);
    return [added.record.discogs_release_id, releaseOf(pushedOffNamed(added.summary)), ...(showMoves ? added.moves.map((m) => releaseOf(m.recordId)) : [])];
  })();

  return (
    // Opened again by itself once the map is generated (the button that opened it is gone): focus goes to "+ Add a new record" after.
    <Sheet title={t("add.title")} onClose={close} focusFallback={() => document.querySelector<HTMLElement>('[data-tour="add"]')}>
      <div className="flex flex-col gap-5">
        {added && (
          <div ref={addedLineRef}>
            <Banner tone={added.summary?.placed && added.summary.pushedOff.length === 0 ? "info" : "warning"} className="flex flex-col gap-1">
              <p ref={addedLineText} tabIndex={-1} className="rounded-[3px]">
                {addedText}
              </p>
              <DiscogsAttribution href={attributionHref(addedReleases)} className="self-start" />
              {!added.undone && (
                <div className="-ml-2 flex flex-wrap gap-1">
                  <button type="button" disabled={app.busy} onClick={(e) => void undo(e.currentTarget)} className={btnText}>
                    {t("app.undo")}
                  </button>
                  <button type="button" onClick={() => onShowRecord(added.record.id, added.target)} className={btnText}>
                    {t("add.showIt")}
                  </button>
                  {added.moves.length > 1 && (
                    <button type="button" aria-expanded={showMoves} onClick={() => setShowMoves((open) => !open)} className={btnText}>
                      {showMoves ? t("app.hideMoves") : t("app.seeMoves")}
                    </button>
                  )}
                </div>
              )}
              {showMoves && !added.undone && <MoveList moves={added.moves} byId={byId} slotName={slotName} className="text-ink" />}
            </Banner>
          </div>
        )}
        <Step n={1} title={t("add.step1")}>
          {!chosen ? (
            <>
              <label htmlFor="discogs-search" className="text-sm text-muted">
                {scratch ? t("add.searchLabelScratch") : t("add.searchLabel")}
              </label>
              <input
                ref={searchField}
                id="discogs-search"
                type="search"
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setExpired(false);
                }}
                placeholder={t("add.searchPlaceholder")}
                className={input}
              />
              <p role="status" className={status?.shown ? "text-sm text-muted" : "sr-only"}>
                {status?.text}
              </p>
              {searchError && searchError.key !== "errors.tooManySearchesRetrying" && (
                <div role="alert" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-danger">
                  <span>{renderMsg(t, searchError)}</span>
                  {/* Waiting alone doesn't search again (only new text does), so offer it. */}
                  <button type="button" onClick={() => setAttempt((a) => a + 1)} className={`${btnSecondarySm} font-normal`}>
                    {t("common.tryAgain")}
                  </button>
                </div>
              )}
              <ul className="flex flex-col">
                {results.map((r) => (
                  <li key={r.discogs_release_id}>
                    {/* Editions look alike: the format line (7″ or LP), where and when it came out, and its catalog number tell them apart. */}
                    <button
                      type="button"
                      disabled={loadingRelease !== null}
                      aria-busy={loadingRelease === r.discogs_release_id}
                      onClick={() => choose(r)}
                      className={`flex w-full items-start gap-3 rounded-[3px] px-2 py-2 text-left hover:bg-mustard-soft disabled:opacity-50 ${loadingRelease === r.discogs_release_id ? "bg-mustard-soft" : ""}`}
                    >
                      <Cover src={r.thumb_url ?? r.cover_url} artist={r.artist} title={r.title} size="sm" decorative />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{displayArtist(r.artist)}</span>
                        <span className="block truncate text-sm text-ink">{r.title}</span>
                        <span className="block text-xs text-muted">{formatLine(r)}</span>
                        <span className="block text-xs text-muted">{[r.year, r.country, r.label, r.catno].filter(Boolean).join(", ")}</span>
                      </span>
                      {r.format_group !== "other" && (
                        // Which shelves it goes on.
                        <span className="mt-0.5 shrink-0 rounded-pill border border-input-line px-2 py-0.5 text-[11px] font-semibold text-ink">{t(`add.tag.${r.format_group}`)}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              {results.length > 0 && <DiscogsAttribution />}
            </>
          ) : (
            <div className="flex gap-3">
              <Cover src={chosen.cover_url ?? chosen.thumb_url} artist={chosen.artist} title={chosen.title} />
              <div className="min-w-0 text-sm">
                <p className="font-display text-lg leading-tight text-ink">{chosen.title}</p>
                <p className="text-muted">
                  {[displayArtist(chosen.artist), chosen.year].filter(Boolean).join(", ")}
                  <br />
                  {[formatLine(chosen), chosen.label].filter(Boolean).join(", ")}
                  {picked?.discogs_release_id === chosen.discogs_release_id && (picked.country || picked.catno) && (
                    <>
                      <br />
                      {[picked.country, picked.catno].filter(Boolean).join(", ")}
                    </>
                  )}
                </p>
                <DiscogsAttribution href={releaseUrl(chosen.discogs_release_id)} />
                <button
                  type="button"
                  onClick={() => {
                    // Back to the same list (no new search); the field gets focus again.
                    setChosen(null);
                    setChosenAt(null);
                    setChosenUntil(null);
                    setPicked(null);
                    setReleaseError(null);
                    setAddFailed(false);
                    setRefetchFailed(false);
                  }}
                  className={`ml-3 text-xs font-semibold text-ink underline underline-offset-2 ${hitArea}`}
                >
                  {t("add.change")}
                </button>
              </div>
            </div>
          )}
          {already && (
            // Already in the collection (this release or another edition): say where, offer to show it, and still allow a second copy.
            <Banner tone="warning" className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {already.sameRelease
                  ? already.slot
                    ? t("add.already", { place: slotName(already.slot) })
                    : t("add.alreadyOff")
                  : already.slot
                    ? t("add.alreadyEdition", { title: already.record.title, artist: displayArtist(already.record.artist), place: slotName(already.slot) })
                    : t("add.alreadyEditionOff", { title: already.record.title, artist: displayArtist(already.record.artist) })}
              </span>
              <button type="button" onClick={() => onShowRecord(already.record.id, already.slot)} className={btnSecondarySm}>
                {t("add.showIt")}
              </button>
            </Banner>
          )}
        </Step>

        <Step n={2} title={goesIn ?? t("add.step2")} muted={!chosen} headingRef={whereHeading}>
          {chosen &&
            (!preview?.media ? (
              <Banner tone="warning">{t("add.noShelf", { group: groupLabel })}</Banner>
            ) : !preview.target ? (
              <Banner tone="warning">{t("add.full")}</Banner>
            ) : (
              <>
                {between && <p className="text-sm text-ink">{between}</p>}
                {placed && (
                  // As in the record card: box-content (it fills the step's width as a stretched flex item), so the locator lands on the record.
                  <div className="surface-interior relative box-content rounded-[3px] border-8 border-walnut" style={{ aspectRatio: aspect }}>
                    <CompartmentDrawing records={placed.drawing} capacity={placed.location.slot.capacity} width={100 * aspect} height={100} foundId={preview.record.id} />
                  </div>
                )}
                {preview.movedCount <= 1 ? (
                  <p className="text-sm text-ink">{t("add.fits")}</p>
                ) : (
                  <div className="text-sm text-ink">
                    <p className="font-semibold">{t("add.moves", { count: preview.movedCount })}</p>
                    <MoveList moves={preview.moves} byId={byIdWithNew} slotName={slotName} className="mt-1" />
                  </div>
                )}
                {pushedOff.length > 0 && (
                  // Adding would push records off the shelves: say which (step 3 offers to make room first).
                  <Banner tone="warning">{t("add.overflowNamed", { count: pushedOff.length, title: byIdWithNew.get(pushedOff[0]!)?.title ?? "" })}</Banner>
                )}
              </>
            ))}
          {releaseError && chosen && <p className="text-xs text-muted">{t("add.fallback", { error: renderMsg(t, releaseError) })}</p>}
        </Step>

        <Step n={3} title={t("add.step3")} muted={!chosen}>
          <div className="flex flex-wrap gap-2">
            {chosen && !preview?.media && onAddShelf && chosen.format_group !== "other" ? (
              // No shelf for its format yet: build one first (adding waits until the map is generated).
              <button
                type="button"
                onClick={() => onAddShelf(chosen.format_group as ShelfMedia, { record: chosen, fetchedAt: chosenAt, shownUntil: chosenUntil ?? 0 })}
                className={`${btnPrimary} text-center max-sm:whitespace-normal`}
              >
                {t(`add.addShelf.${chosen.format_group as ShelfMedia}`)}
              </button>
            ) : (
              <>
                {/* No room for it, or it would push records off: making room is the main way; adding stays possible. */}
                {noRoom && onGrowShelf && (
                  <button type="button" onClick={() => onGrowShelf(preview!.media!, { record: chosen!, fetchedAt: chosenAt, shownUntil: chosenUntil ?? 0 })} className={btnPrimary}>
                    {t("add.grow")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={app.busy || refetching || !chosen || !preview?.media}
                  onClick={() => void add()}
                  className={noRoom && onGrowShelf ? btnSecondary : btnPrimary}
                >
                  {app.busy || refetching ? t("add.adding") : noRoom ? t("add.addAnyway") : t("add.add")}
                </button>
              </>
            )}
            <button type="button" onClick={close} className={btnSecondary}>
              {addedIds.length > 0 ? t("common.done") : t("common.cancel")}
            </button>
          </div>
          {addFailed && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t("notices.addFailed")}
            </p>
          )}
          {refetchFailed && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {t("add.refreshFailed")}
            </p>
          )}
          {!scratch && <p className="text-xs text-muted">{t("add.discogsUnchanged")}</p>}
        </Step>
      </div>
    </Sheet>
  );
}
