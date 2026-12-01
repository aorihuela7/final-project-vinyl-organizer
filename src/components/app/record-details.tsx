"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { artistIdentity, displayArtist, locate, type Location } from "@/lib/layout";
import { percent } from "@/lib/design";
import { formatLine, offMapText, slotTitle } from "@/lib/shelf/describe";
import { releaseUrl } from "@/lib/discogs/map";
import type { TracklistSection } from "@/lib/discogs/tracklist";
import { readTracklist, rememberTracklist, tracklistExpiry, tracklistShownUntil } from "@/lib/discogs/tracklist-cache";
import { ApiError, apiError, retryDelay } from "@/lib/errors";
import { scrollBehavior } from "@/lib/motion";
import { drawnRecord, offMapReasons, type MediaView, type ShelfConfig, type StoredRecord, type TempLocation } from "@/lib/shelf/model";
import { CD_ROW_ASPECT } from "@/lib/shelf/templates";
import { OutBanner, TakeOutChooser } from "./temporary";
import { genreName } from "@/i18n/core";
import { useI18n } from "@/i18n/client";
import { Banner, btnCloseOnWalnut, btnPrimarySm, btnSecondarySm, card, waitingButton } from "../ui";
import { CompartmentDrawing } from "./compartment-drawing";
import { Cover } from "./cover";
import { DiscogsAttribution } from "./discogs-attribution";

export function findLocation(views: MediaView[], recordId: string): Location | null {
  for (const v of views) {
    const loc = locate(v.index, recordId);
    if (loc) return loc;
  }
  return null;
}

/** The id of the record's title in a card whose place heading is `headingId`. */
export const recordTitleId = (headingId: string) => `${headingId}-record`;

/** What names a card, or the sheet it's in: the record's title, then its place ("Abbey Road, Living room, row 1, column 2"). */
export const recordCardLabelledBy = (headingId: string) => `${recordTitleId(headingId)} ${headingId}`;

/** Where focus goes after each action in the card (see focusNext). */
const FOCUS_TARGETS = {
  chooser: "[data-take-out] button",
  out: "[data-out-banner]",
  back: "[data-back-here]",
  remove: "[data-remove-cancel]",
  takeOutButton: "[data-take-out-button]",
  removeButton: "[data-remove-button]",
} as const;

type CardProps = {
  record: StoredRecord;
  location: Location | null;
  views: MediaView[];
  config: ShelfConfig;
  byId: Map<string, StoredRecord>;
  onShowOnMap?: () => void;
  /** A neighbor picked; `keyboard`: with Enter or Space (the new card's heading can take focus, as the old card is gone). */
  onPickRecord?: (id: string, keyboard: boolean) => void;
  /** In a sheet: Close in the walnut band. */
  onClose?: () => void;
  headingId?: string;
  /** Temporary locations: where the record is if it's out, and the places to take it to. Both resolve to whether it worked. */
  locations?: TempLocation[];
  busy?: boolean;
  onTakeOut?: (name: string) => Promise<boolean>;
  onPutBack?: () => Promise<boolean>;
  /** Records added by hand can be removed (not in the guest view). */
  onRemove?: () => void;
  /** A collection started from scratch: no Discogs collection to mention. */
  fromScratch?: boolean;
};

/**
 * The record card: where it is (the walnut band), the record, its compartment
 * with it highlighted, the two records on each side, the Discogs link with
 * the actions, and its tracklist. The actions come before the tracklist, so
 * they're in view without scrolling past it, and what they lead to (choosing
 * a place, the record being out, back on the shelf, removing it) opens right
 * under them, where the user is looking.
 */
export function RecordCard({
  record,
  location,
  views,
  config,
  byId,
  onShowOnMap,
  onPickRecord,
  onClose,
  headingId = "record-card-title",
  locations = [],
  busy = false,
  onTakeOut,
  onPutBack,
  onRemove,
  fromScratch = false,
}: CardProps) {
  const tr = useI18n();
  const { t, locale } = tr;
  const [choosing, setChoosing] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Put back from this card: said here, where it happened, as well as in the notice at the top of the page.
  const [back, setBack] = useState(false);
  const outside = record.temp_location_id ? (locations.find((l) => l.id === record.temp_location_id) ?? null) : null;
  const furniture = location ? config.furniture.find((f) => f.key === location.slot.shelfKey) : undefined;
  const place = location ? slotTitle(location.slot, furniture, t) : null;

  // After an action, focus follows what it opened under the actions, and goes back to its button when that's
  // cancelled (never when the card just opens): the button pressed is gone by then.
  const root = useRef<HTMLElement>(null);
  const focusNext = useRef<keyof typeof FOCUS_TARGETS | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    const target = next ? root.current?.querySelector<HTMLElement>(FOCUS_TARGETS[next]) : null;
    if (!target) return;
    focusNext.current = null;
    target.focus({ preventScroll: true });
    // The whole block in view (the chooser's options and its field, not only its first button).
    (target.closest<HTMLElement>("[data-status-block]") ?? target).scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
  });
  const takeOut = async (name: string) => {
    if (!onTakeOut || !(await onTakeOut(name))) return;
    setChoosing(false);
    setBack(false);
    focusNext.current = "out";
  };
  const putBack = async () => {
    if (!onPutBack || !(await onPutBack())) return;
    setBack(true);
    focusNext.current = "back";
  };
  // Off the map: the same reasons as the map's banners (no shelf for its format, outside the sections, no room).
  // Formats that never go on a shelf aren't loaded at all (withoutOtherFormats), so there's no reason to give for them.
  const reason = location ? null : offMapReasons(views)(record);
  const offMapReason = reason ? offMapText(reason, tr, "long") : t("record.doesntFit");

  const genres = [record.genre ? genreName(locale, record.genre) : null, ...(record.styles ?? [])].filter(Boolean).join(", ");
  const view = location ? views.find((v) => v.index.slotById.has(location.slot.id)) : undefined;
  const drawing =
    location && view ? (view.index.bySlot.get(location.slot.id) ?? []).map((r) => drawnRecord(r.id, byId.get(r.id), view.media, config.settings.thicknessByFormat)) : [];

  // A wide crop of the compartment; a row of CDs is already wider than that.
  const detailAspect = view?.media === "cd" ? CD_ROW_ASPECT : 1.6;

  return (
    <article ref={root} className={`${card} grid gap-3.5 overflow-hidden pb-[18px]`} aria-labelledby={recordCardLabelledBy(headingId)} data-record-card>
      <header className="surface-walnut flex items-start justify-between gap-3 px-[18px] py-3">
        <div className="min-w-0">
          {/* Takes focus after a pick made with the keyboard (focusRecordCard): marked with a mustard underline, not a frame around the band.
              Next to the map it says the place, then the record and where it stands as its description (the page's live
              line stays quiet then); a sheet is already named by both. */}
          <h2
            id={headingId}
            tabIndex={-1}
            data-card-heading
            aria-describedby={onClose ? undefined : `${recordTitleId(headingId)} ${headingId}-position`}
            className="font-display text-lg leading-tight focus-visible:underline focus-visible:decoration-mustard focus-visible:decoration-2 focus-visible:underline-offset-4 focus-visible:shadow-none focus-visible:outline-none"
          >
            {place ?? t("record.offMap")}
          </h2>
          <p id={`${headingId}-position`} className="text-sm opacity-85">
            {location
              ? t("record.position", { index: location.indexInSlot + 1, total: location.totalInSlot, pct: percent(location.fraction) })
              : offMapReason}
          </p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className={btnCloseOnWalnut}>
            {t("common.close")}
          </button>
        )}
      </header>

      <div className="mx-[18px] grid grid-cols-[104px_1fr] items-center gap-3.5">
        <Cover src={record.cover_url ?? record.thumb_url} artist={record.artist} title={record.title} size="detail" />
        <div className="min-w-0">
          <h3 id={recordTitleId(headingId)} className="font-display text-2xl leading-[1.1] text-ink">
            {record.title}
          </h3>
          <p className="mt-1 text-sm text-muted">
            {displayArtist(record.artist)}, {record.year ?? t("record.yearUnknown")}
            {record.label && (
              <>
                <br />
                {record.label}
              </>
            )}
            <br />
            {formatLine(record) || t("record.formatUnknown")}
            {genres && (
              <>
                <br />
                {genres}
              </>
            )}
          </p>
        </div>
      </div>

      {location && view && (
        <>
          {/* box-content: the aspect ratio is the inside's, the drawing's own, so the locator lands on the record (see CompartmentDrawing). */}
          <div
            className="surface-interior relative mx-[18px] box-content rounded-[3px] border-8 border-walnut"
            style={{ aspectRatio: detailAspect }}
            role="img"
            aria-label={t("record.drawingLabel", { index: location.indexInSlot + 1, total: location.totalInSlot })}
          >
            <CompartmentDrawing records={drawing} capacity={location.slot.capacity} width={100 * detailAspect} height={100} foundId={record.id} />
          </div>
          <Neighbors location={location} record={record} config={config} byId={byId} onPick={onPickRecord} />
        </>
      )}

      <div className="mx-[18px] flex flex-wrap items-center justify-between gap-2.5 text-[13px]">
        <DiscogsAttribution href={releaseUrl(record.discogs_release_id)} className="text-[13px] text-ink" />
        <span className="flex flex-wrap gap-2">
          {location && !outside && onTakeOut && !choosing && (
            <button
              type="button"
              onClick={() => {
                setChoosing(true);
                setRemoving(false);
                focusNext.current = "chooser";
              }}
              data-take-out-button
              className={btnSecondarySm}
            >
              {t("temp.takeOut")}
            </button>
          )}
          {location && onShowOnMap && (
            <button type="button" onClick={onShowOnMap} className={btnSecondarySm}>
              {t("record.showOnMap")}
            </button>
          )}
          {record.origin === "added" && onRemove && !removing && (
            <button
              type="button"
              onClick={() => {
                setRemoving(true);
                setChoosing(false);
                focusNext.current = "remove";
              }}
              data-remove-button
              className={btnSecondarySm}
            >
              {t("record.remove")}
            </button>
          )}
        </span>
      </div>

      {/* What the actions lead to, right under them. */}
      <div className="grid gap-3.5 empty:hidden">
        {choosing && onTakeOut ? (
          <div className="mx-[18px]" data-take-out data-status-block>
            <TakeOutChooser
              locations={locations}
              busy={busy}
              onChoose={(name) => void takeOut(name)}
              onCancel={() => {
                setChoosing(false);
                focusNext.current = "takeOutButton";
              }}
            />
          </div>
        ) : outside ? (
          <div data-status-block>
            <OutBanner location={outside} place={place} busy={busy} onPutBack={onPutBack ? () => void putBack() : undefined} />
          </div>
        ) : back && place ? (
          <div data-status-block>
            <Banner className="mx-[18px]">
              <p tabIndex={-1} data-back-here className="rounded-[3px] font-semibold">
                {t("temp.backHere", { place })}
              </p>
            </Banner>
          </div>
        ) : null}

        {removing && onRemove && (
          <div data-status-block>
            <Banner tone="warning" role="alert" className="mx-[18px]">
              <p>{t(fromScratch ? "record.removeConfirmScratch" : "record.removeConfirm", { title: record.title })}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {/* It keeps focus while the removal saves; the card goes once it's done. */}
                <button type="button" {...waitingButton(busy, onRemove)} className={btnPrimarySm}>
                  {t("record.removeYes")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemoving(false);
                    focusNext.current = "removeButton";
                  }}
                  data-remove-cancel
                  className={btnSecondarySm}
                >
                  {t("common.cancel")}
                </button>
              </div>
            </Banner>
          </div>
        )}
      </div>

      {record.discogs_release_id ? <Tracklist releaseId={record.discogs_release_id} /> : null}
    </article>
  );
}

/** Five columns in physical order: two to the left, this one, two to the right. */
function Neighbors({
  location,
  record,
  config,
  byId,
  onPick,
}: {
  location: Location;
  record: StoredRecord;
  config: ShelfConfig;
  byId: Map<string, StoredRecord>;
  onPick?: (id: string, keyboard: boolean) => void;
}) {
  const { t } = useI18n();
  const left = [...location.before];
  while (left.length < 2) left.unshift(null as never);
  const right = [...location.after];
  while (right.length < 2) right.push(null as never);
  const columns: Array<{ id: string; slotId: string; caption: string; me?: boolean } | null> = [
    left[0] ? { id: left[0].record.id, slotId: left[0].slot.id, caption: t("record.twoLeft") } : null,
    left[1] ? { id: left[1].record.id, slotId: left[1].slot.id, caption: t("record.justLeft") } : null,
    { id: record.id, slotId: location.slot.id, caption: t("record.thisOne"), me: true },
    right[0] ? { id: right[0].record.id, slotId: right[0].slot.id, caption: t("record.justRight") } : null,
    right[1] ? { id: right[1].record.id, slotId: right[1].slot.id, caption: t("record.twoRight") } : null,
  ];

  // Each column is four rows shared by all five (a subgrid): the cover, at most two lines of title, the artist
  // when it's someone else, and where it is. So titles, artists, and positions line up across the columns.
  const rows = "row-span-4 grid grid-rows-subgrid";
  return (
    <div className="mx-[18px]">
      <h3 className="sr-only">{t("record.neighbors")}</h3>
      <ol className="grid grid-cols-5 grid-rows-[repeat(4,auto)] gap-x-2 text-[11px] leading-tight">
        {columns.map((c, i) => {
          const r = !c ? undefined : c.id === record.id ? record : byId.get(c.id);
          if (!c || !r) return <li key={i} aria-hidden className={rows} />;
          const other = c.slotId !== location.slot.id;
          const slot = other ? [...location.before, ...location.after].find((nb) => nb.record.id === c.id)?.slot : undefined;
          const elsewhere = slot ? slotTitle(slot, config.furniture.find((f) => f.key === slot.shelfKey), t) : null;
          const body = (
            <>
              <Cover src={r.thumb_url ?? r.cover_url} artist={r.artist} title={r.title} size="fill" className={c.me ? "outline-3 outline-mustard" : ""} decorative />
              <span className="mt-1 line-clamp-2">{r.title}</span>
              {/* The shelf is scanned by artist: a neighbor by someone else says who (titles like "Greatest Hits" don't). */}
              <span className="truncate">{!c.me && artistIdentity(r.artist) !== artistIdentity(record.artist) ? displayArtist(r.artist) : null}</span>
              <span>
                <span className="block">{c.caption}</span>
                {elsewhere && <span className="block">{t("record.inPlace", { place: elsewhere })}</span>}
              </span>
            </>
          );
          return (
            <li key={i} className={`${rows} ${c.me ? "font-semibold text-ink" : "text-muted"}`} aria-current={c.me ? "true" : undefined}>
              {onPick && !c.me ? (
                // A click from the keyboard has no pointer behind it (detail 0).
                <button type="button" onClick={(e) => onPick(c.id, e.detail === 0)} className={`${rows} w-full text-left`}>
                  {body}
                </button>
              ) : (
                body
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** How long the card stays on a record before asking for its tracklist: records passed on the way (the rail's arrow keys, "Just to the right") ask nothing. */
const TRACKLIST_DELAY_MS = 300;

/** For one release and attempt (`key`): shown (until `expiresAt`), waiting to try again by itself, or failed. */
type TracklistState =
  | { key: string; status: "ready"; sections: TracklistSection[]; expiresAt: number }
  | { key: string; status: "waiting" }
  | { key: string; status: "error" };

/**
 * The tracklist from Discogs, loaded on demand: grouped by side, with headings
 * and index tracks. One seen earlier in this visit shows at once, without
 * asking again (src/lib/discogs/tracklist-cache.ts). Too many in a minute
 * (a fair, everyone on one connection): it says so and tries once more by
 * itself when the server says it can.
 */
export function Tracklist({ releaseId }: { releaseId: number }) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const key = `${releaseId}:${attempt}`;
  const [result, setResult] = useState<TracklistState | null>(() => {
    const kept = readTracklist(releaseId);
    return kept ? { key, status: "ready", ...kept } : null;
  });
  const current = result?.key === key ? result : null;
  const expiresAt = current?.status === "ready" ? current.expiresAt : null;

  useEffect(() => {
    const controller = new AbortController();
    let retried = false;
    const run = async () => {
      const kept = readTracklist(releaseId);
      if (kept) return setResult({ key, status: "ready", ...kept });
      try {
        const res = await fetch(`/api/discogs/release/${releaseId}`, { signal: controller.signal });
        if (!res.ok) throw await apiError(res);
        const json = (await res.json()) as { tracklist?: TracklistSection[]; fetchedAt?: string };
        const sections = json.tracklist ?? [];
        const now = Date.now();
        const until = tracklistExpiry(json.fetchedAt, res.headers.get("date"), now);
        if (until !== null) rememberTracklist(releaseId, sections, until, now);
        const shownUntil = tracklistShownUntil(until, now);
        // Already six hours old by the time it got here: not shown ("Try again" asks for it again).
        if (shownUntil === null) return setResult({ key, status: "error" });
        setResult({ key, status: "ready", sections, expiresAt: shownUntil });
      } catch (err) {
        if (controller.signal.aborted) return;
        // Too many tracklists in a minute, here or on the app's Discogs token: wait as long as the server says, then try once more.
        if (!retried && err instanceof ApiError && (err.status === 429 || err.code === "discogs_busy")) {
          retried = true;
          setResult({ key, status: "waiting" });
          timer = setTimeout(() => void run(), retryDelay(err, 3000, 1000, 60_000));
          return;
        }
        console.error(err);
        setResult({ key, status: "error" });
      }
    };
    // Kept from earlier: at once. Otherwise only once the card has stayed on this record for a moment.
    let timer = setTimeout(() => void run(), readTracklist(releaseId) ? 0 : TRACKLIST_DELAY_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [releaseId, key]);

  // Discogs data is never shown more than six hours after Discogs sent it: then it's asked for again. A timer only
  // counts the time the device is awake (after a laptop sleeps it fires hours late), so the clock is also checked
  // when the page comes back into view or gets focus, and every minute.
  useEffect(() => {
    if (expiresAt === null) return;
    const expire = () => setAttempt((a) => a + 1);
    const check = () => {
      if (Date.now() >= expiresAt) expire();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    const timer = setTimeout(expire, Math.max(0, expiresAt - Date.now()));
    const minute = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      clearInterval(minute);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [expiresAt]);

  const state = current ?? { status: "loading" as const };

  const sideName = (side: string | null) => {
    if (side === null) return null;
    if (side.startsWith("disc:")) return t("record.disc", { n: Number(side.slice(5)) });
    if (side.startsWith("medium:")) return side.slice(7);
    return t("record.side", { side });
  };

  return (
    <section className="mx-[18px]" aria-labelledby={`tracklist-${releaseId}`} aria-busy={state.status === "loading" || state.status === "waiting"}>
      <h3 id={`tracklist-${releaseId}`} className="mb-1.5 font-display text-[17px] text-ink">
        {t("record.tracklist")}
      </h3>
      {state.status === "waiting" && (
        <p role="status" className="mb-1.5 text-sm text-muted">
          {t("record.tracklistWaiting")}
        </p>
      )}
      {(state.status === "loading" || state.status === "waiting") && (
        <ul aria-label={t("common.loading")} className="grid gap-1.5">
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-5 animate-pulse rounded-[3px] bg-rule" style={{ width: `${90 - i * 12}%` }} />
          ))}
        </ul>
      )}
      {state.status === "error" && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink" role="alert">
          <span>{t("record.tracklistFailed")}</span>
          <button type="button" onClick={() => setAttempt((a) => a + 1)} className={btnSecondarySm}>
            {t("common.tryAgain")}
          </button>
        </div>
      )}
      {state.status === "ready" && state.sections.length === 0 && <p className="text-sm text-muted">{t("record.noTracklist")}</p>}
      {state.status === "ready" &&
        state.sections.map((section, i) => (
          <div key={i}>
            {sideName(section.side) && <h4 className="mt-2.5 mb-1 border-b-2 border-brass pb-0.5 text-[13px] font-semibold text-muted">{sideName(section.side)}</h4>}
            <ol className="list-none p-0">
              {section.items.map((item, j) =>
                item.kind === "heading" ? (
                  <li key={j} className="mt-2 text-[13px] font-semibold text-ink">
                    {item.title}
                  </li>
                ) : (
                  <li key={j} className="border-b border-rule py-[3px] text-sm">
                    <TrackRow track={item} />
                    {item.parts && (
                      <ol className="list-none pl-[52px]">
                        {item.parts.map((part, k) => (
                          <li key={k} className="py-[2px] text-[13px]">
                            <TrackRow track={part} />
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                ),
              )}
            </ol>
          </div>
        ))}
    </section>
  );
}

function TrackRow({ track }: { track: { position: string; title: string; duration: string | null } }) {
  return (
    <span className="grid grid-cols-[44px_1fr_auto] gap-2">
      <span className="text-muted tabular-nums">{track.position}</span>
      <span className="text-ink">{track.title}</span>
      <span className="text-muted tabular-nums">{track.duration ?? ""}</span>
    </span>
  );
}

/** The detail column's resting state on larger screens, before a record is chosen: what to do, and records to try. */
export function RecordCardEmpty({ tryRecords }: { tryRecords?: ReactNode }) {
  const { t } = useI18n();
  return (
    <article className={`${card} overflow-hidden`}>
      <header className="surface-walnut px-[18px] py-3">
        <h2 className="font-display text-lg">{t("record.emptyTitle")}</h2>
      </header>
      <div className="grid gap-3 px-[18px] py-4">
        <p className="text-sm text-muted">{t("record.emptyText")}</p>
        {tryRecords}
      </div>
    </article>
  );
}

