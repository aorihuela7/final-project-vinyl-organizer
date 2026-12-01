"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SORT_LEVELS, type ShelfMedia, type SortLevel } from "@/lib/layout";
import {
  changeMedia,
  changeTemplate,
  discsOf,
  flowOrder,
  groupOf,
  newFurniture,
  renameForSize,
  resizeAndRename,
  sizeLabel,
  uniqueShelfName,
  templateLabel,
  templateSizeLabel,
  type CompartmentConfig,
  type FurnitureConfig,
  type ShelfConfig,
  type StoredRecord,
} from "@/lib/shelf/model";
import { builderCellLabel, sectionNames, slotPlace } from "@/lib/shelf/describe";
import { removeShelf, restoreShelf, setupRows, type RemovedShelf } from "@/lib/shelf/removed-rows";
import { arrowAfterMove } from "@/lib/shelf/reorder";
import { groupFills, openUnits, shelfHolds, type FillRecord, type GroupFill } from "@/lib/shelf/capacity";
import { MAX_COLS, MAX_CUBE_ROWS, TEMPLATES, compartmentAspect, isBoxTemplate, rowsPerCube, type TemplateId } from "@/lib/shelf/templates";
import { suggestTitleLevel } from "@/lib/shelf/sort-hint";
import { miniSize } from "@/lib/visual/mini";
import { scrollBehavior } from "@/lib/motion";
import { useI18n } from "@/i18n/client";
import type { Translator } from "@/i18n/core";
import { genreName } from "@/i18n/core";
import { Banner, btnDangerSm, btnPrimary, btnPrimarySm, btnSecondary, btnSecondarySm, card, hitArea, input, select, waitingButton } from "../ui";
import { Furniture, shelfCells, type CompartmentProps } from "./furniture";
import { DiscogsAttribution } from "./discogs-attribution";
import { releaseUrl } from "@/lib/discogs/map";
import { Sheet } from "./sheet";
import { passFocus } from "./pass-focus";
import type { MapPreview, ShelfApp } from "./use-shelf-app";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? Math.round(n) : min));

const field = "flex flex-col gap-1 text-sm text-muted";
/** Fields and selects: the same paper pills as everywhere else (ui.tsx). */
const control = input;

/** Gives an element focus once React has drawn it (the next frame), so keyboard focus is never left on the page. */
function focusSoon(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

/**
 * A number you can clear and type over, as on a phone: what you type stays as
 * text while you type, and the value is checked (rounded, kept between min
 * and max) only when you leave the field or press Enter, so "5" never becomes
 * "15" and a shelf is never resized to an in-between value. Left empty, it
 * goes back to its value, or to null with `allowEmpty` (a compartment's own
 * capacity, where empty means the shelf's).
 */
function NumberField({
  value,
  min,
  max,
  onCommit,
  onTyping,
  allowEmpty = false,
  className = control,
  placeholder,
  autoFocus,
  id,
  describedBy,
}: {
  value: number | null;
  min: number;
  max: number;
  onCommit: (value: number | null) => void;
  /** Something is typed and not checked yet (true), or it was (false): Shelves & order already counts it as an edit. */
  onTyping?: (typing: boolean) => void;
  allowEmpty?: boolean;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  id?: string;
  describedBy?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const typing = useRef<typeof onTyping>(undefined);
  // Gone while something was typed (it can't be checked any more): it's no longer being typed.
  useEffect(() => () => typing.current?.(false), []);
  const commit = () => {
    if (text === null) return;
    setText(null);
    typing.current = undefined;
    onTyping?.(false);
    const typed = text.trim();
    if (typed === "") {
      if (allowEmpty && value !== null) onCommit(null);
      return;
    }
    const next = clamp(Number(typed), min, max);
    if (next !== value) onCommit(next);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      id={id}
      min={min}
      max={max}
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-describedby={describedBy}
      value={text ?? (value === null ? "" : String(value))}
      onChange={(e) => {
        if (text === null) {
          typing.current = onTyping;
          onTyping?.(true);
        }
        setText(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        commit();
      }}
      className={className}
    />
  );
}

/** A shelf's automatic name: its template's, with its size ("Cube shelf 3×2", "Tower 1×5", "Record box"). */
function automaticName(t: Translator["t"], f: FurnitureConfig): string {
  return renameForSize(shelfName(t, f.template), templateSizeLabel(f.template), sizeLabel(f));
}

type Counts = Record<ShelfMedia | "other", number>;

export type { RemovedShelf };

/**
 * Unsaved edits in Shelves & order. They live above the view, so switching to
 * the map and back keeps them; they go when the map is generated or the user
 * discards them. `base` says what they were started from (the account, the
 * collection, its saved shelves): edits for something that changed since are dropped.
 */
export type SetupDraft = { base: string; config: ShelfConfig; removed: RemovedShelf[] };

/**
 * A shelf prepared from "Add a new record" or the map: added or made bigger, and the record waiting for it, if any
 * (its title, and its release for the "Data provided by Discogs" next to it).
 */
export type PreparedShelf = { kind: "add" | "grow"; key: string; title: string | null; releaseId: number | null };

/** A new shelf's name: the template's, with its size ("Tower 1×5", "Custom shelf 3×3"). */
function shelfName(t: Translator["t"], id: TemplateId): string {
  return id === "custom" ? t("builder.customName", { size: templateSizeLabel(id) }) : t(`templates.${id}`);
}

/**
 * Another template for a shelf. A name that is still the old template's own
 * (at any size) becomes the new template's; a name the user wrote keeps its
 * words, with the size updated if it has one.
 */
function withTemplate(t: Translator["t"], f: FurnitureConfig, id: TemplateId): FurnitureConfig {
  const next = changeTemplate(f, id);
  const ownName = renameForSize(shelfName(t, f.template), templateSizeLabel(f.template), sizeLabel(f));
  const name =
    !f.name.trim() || f.name === ownName
      ? renameForSize(shelfName(t, id), templateSizeLabel(id), sizeLabel(next))
      : renameForSize(f.name, sizeLabel(f), sizeLabel(next));
  return { ...next, name };
}

/**
 * Shelves & order: the shelves as walnut furniture, one open in the builder at
 * a time, the room on them (free space, thickness by format, and how full each
 * format would be), and the sort order. No drag and drop.
 */
export function SetupView({
  app,
  initial,
  edits,
  onEdit,
  dirty,
  records,
  prepared = null,
  onSaved,
  onCancel,
}: {
  app: ShelfApp;
  /** What's saved (or, before the first map, the suggested shelves). */
  initial: ShelfConfig;
  /** The unsaved edits, or null when there are none. */
  edits: SetupDraft | null;
  /** Changes the edits; `change` gets the current ones, or a fresh copy of `initial`. */
  onEdit: (change: (draft: SetupDraft) => SetupDraft) => void;
  /** The edits differ from what's saved. */
  dirty: boolean;
  records: StoredRecord[];
  /** A shelf added or made bigger from "Add a new record" or the map: it opens in the builder. */
  prepared?: PreparedShelf | null;
  /** The map was generated with the edits. */
  onSaved: () => void;
  /** Leave without saving: the edits are discarded. */
  onCancel: () => void;
}) {
  const { t, locale, list } = useI18n();
  const draft = edits?.config ?? initial;
  const removed = edits?.removed ?? [];
  const setDraft = (change: (d: ShelfConfig) => ShelfConfig) => onEdit((e) => ({ ...e, config: change(e.config) }));
  const hasMap = !!app.data?.config;
  const [preview, setPreview] = useState<MapPreview | null>(null);
  // The last save failed: the sheet stays open with the edits, and says so.
  const [saveFailed, setSaveFailed] = useState(false);
  const closePreview = () => {
    setPreview(null);
    setSaveFailed(false);
  };
  // Cancel with unsaved edits asks first. "Keep editing" gives focus back to Cancel; "Discard" leaves for the map.
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  // A number being typed in the builder, not checked yet: it counts as an edit, so the bar
  // under the shelves is already the one for saving when the click that ends the typing lands on it.
  const [typing, setTyping] = useState(false);
  const editing = dirty || typing;
  const [openKey, setOpenKey] = useState<string | null>(() =>
    prepared ? prepared.key : initial.furniture.length > 0 && !hasMap ? [...initial.furniture].sort((a, b) => a.sortIndex - b.sortIndex)[0]!.key : null,
  );
  /** Opens a shelf in the builder, with focus on its heading (it takes the place of the card that had focus). */
  const openShelf = (key: string) => {
    setOpenKey(key);
    focusSoon(`shelf-${key}-title`);
  };
  /** Closes the builder: focus goes back to the shelf's Edit. */
  const closeShelf = (key: string) => {
    setOpenKey(null);
    focusSoon(`edit-shelf-${key}`);
  };
  const preparedKey = prepared?.key;
  useEffect(() => {
    if (!preparedKey) return;
    // Show why we're here: the note, with the new or bigger shelf open right under it.
    const timer = setTimeout(() => document.getElementById("prepared-shelf")?.scrollIntoView({ block: "start", behavior: scrollBehavior() }), 50);
    return () => clearTimeout(timer);
  }, [preparedKey]);

  // While the sticky bar is up, the page's scroll padding is its height (it grows with the unsaved note and the
  // missing-name reason): a control that gets focus, by Tab or by opening, scrolls in above the bar, not under it.
  const measureBar = useCallback((bar: HTMLDivElement | null) => {
    if (!bar) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.scrollPaddingBottom = `${Math.ceil(bar.getBoundingClientRect().height) + 12}px`;
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.scrollPaddingBottom = "";
    };
  }, []);

  // Places per group with thickness by format (a double album takes 2), records otherwise: what a new shelf should hold.
  const thickness = !!draft.settings.thicknessByFormat;
  const counts = useMemo<Counts>(() => {
    const c: Counts = { lp: 0, single: 0, cd: 0, other: 0 };
    for (const r of records) c[groupOf(r)] += thickness ? discsOf(r) : 1;
    return c;
  }, [records, thickness]);
  // What the live meters need of each record: its group, its genre (for sections), and its places.
  const fillRecords = useMemo<FillRecord[]>(() => records.map((r) => ({ media: groupOf(r), genre: r.genre, places: thickness ? discsOf(r) : 1 })), [records, thickness]);
  const fills = useMemo(() => groupFills(draft.furniture, fillRecords, draft.settings.slackPct), [draft.furniture, fillRecords, draft.settings.slackPct]);

  const sorted = (list: readonly FurnitureConfig[]) => [...list].sort((a, b) => a.sortIndex - b.sortIndex);
  const furniture = sorted(draft.furniture);
  // Sections a shelf can hold: the genres in the collection.
  const sectionOptions = useMemo(() => {
    const genres = [...new Set(records.map((r) => r.genre).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
    return { genres };
  }, [records]);

  // The rows on screen: the shelves in flow order, with removed ones still shown where they were.
  const rows = setupRows(furniture, removed);

  const update = (key: string, change: (f: FurnitureConfig) => FurnitureConfig) =>
    setDraft((d) => ({ ...d, furniture: d.furniture.map((f) => (f.key === key ? change(f) : f)) }));

  const reindex = (list: FurnitureConfig[]) => list.map((f, i) => ({ ...f, sortIndex: i }));

  const move = (key: string, delta: -1 | 1, button: HTMLElement) => {
    setDraft((d) => {
      const list = sorted(d.furniture);
      const i = list.findIndex((f) => f.key === key);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return d;
      [list[i], list[j]] = [list[j]!, list[i]!];
      return { ...d, furniture: reindex(list) };
    });
    // At the top or the bottom, the arrow pressed is disabled: focus goes to the other one, which can move it back.
    const at = furniture.findIndex((f) => f.key === key) + delta;
    const other = at >= 0 && at < furniture.length ? arrowAfterMove(at, furniture.length, delta) : null;
    if (other) passFocus(button, () => document.getElementById(`move-${other}-${key}`));
  };

  // Removing is undoable: the card turns into "You removed …" with Undo, until the edits are saved or discarded.
  const remove = (key: string) => {
    if (!furniture.some((f) => f.key === key)) return;
    onEdit((e) => removeShelf(e, key));
    if (openKey === key) setOpenKey(null);
    focusSoon(`undo-remove-${key}`);
  };

  // Back where its row is: after the shelves shown above it.
  const restore = (entry: RemovedShelf) => {
    onEdit((e) => restoreShelf(e, entry.shelf.key));
    focusSoon(`edit-shelf-${entry.shelf.key}`);
  };

  const add = (id: TemplateId) => {
    const hasSinglesShelf = draft.furniture.some((f) => f.media === "single");
    // A new shelf holds the biggest format group (LPs on ties, and when there are no records), or singles for a record box when they have no shelf yet.
    const biggest = (["single", "cd"] as const).reduce<ShelfMedia>((best, m) => (counts[m] > counts[best] ? m : best), "lp");
    const media: ShelfMedia = id === "record_box" && counts.single > 0 && !hasSinglesShelf ? "single" : biggest;
    const shelf = newFurniture(id, draft.furniture.length, media, uniqueShelfName(shelfName(t, id), draft.furniture.map((f) => f.name)));
    setDraft((d) => ({ ...d, furniture: [...d.furniture, shelf] }));
    openShelf(shelf.key);
  };

  const setLevel = (i: number, value: SortLevel | "") =>
    setDraft((d) => {
      const levels = [...d.settings.sortLevels];
      if (value === "") levels.splice(i);
      else levels[i] = value;
      const unique = levels.filter((l, k) => l && levels.indexOf(l) === k).slice(0, 3);
      return { ...d, settings: { ...d.settings, sortLevels: unique.length ? unique : ["artist"] } };
    });

  const setSlack = (value: number) => setDraft((d) => ({ ...d, settings: { ...d.settings, slackPct: clamp(value, 0, 50) } }));
  const named = draft.furniture.every((f) => f.name.trim());
  const canGenerate = draft.furniture.length > 0 && named;
  const openPreview = () => setPreview(app.previewMap(draft));

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="shelves-heading" data-tour="shelves">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="shelves-heading" className="font-display text-2xl text-ink">
            {t("builder.yourShelves")}
          </h2>
          <p className="text-sm text-muted">{t("builder.flowOrder")}</p>
        </div>

        {rows.map((row) => {
          if (row.kind === "removed") {
            const { shelf } = row.entry;
            return (
              <div
                key={`removed-${shelf.key}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-dashed border-input-line px-3 py-2.5 text-sm text-ink"
              >
                <span id={`removed-${shelf.key}`}>{t("builder.removedShelf", { name: shelf.name.trim() || t("builder.newShelf") })}</span>
                <button
                  id={`undo-remove-${shelf.key}`}
                  type="button"
                  aria-describedby={`removed-${shelf.key}`}
                  onClick={() => restore(row.entry)}
                  className={btnSecondarySm}
                >
                  {t("app.undo")}
                </button>
              </div>
            );
          }
          const f = row.shelf;
          const shelf =
            f.key === openKey ? (
              <ShelfBuilder
                key={f.key}
                furniture={f}
                sectionOptions={sectionOptions}
                all={draft.furniture}
                fills={fills}
                thickness={thickness}
                onChange={(change) => update(f.key, change)}
                onTyping={setTyping}
                onClose={() => closeShelf(f.key)}
              />
            ) : (
              <ShelfCard
                key={f.key}
                furniture={f}
                first={row.index === 0}
                last={row.index === furniture.length - 1}
                onEdit={() => openShelf(f.key)}
                onMove={(delta, button) => move(f.key, delta, button)}
                onRemove={() => remove(f.key)}
              />
            );
          if (f.key !== prepared?.key) return shelf;
          // The shelf prepared for a format, with why it's here right above it.
          return (
            <Fragment key={f.key}>
              <div id="prepared-shelf" className="scroll-mt-4">
                <Banner>
                  {prepared.title ? (
                    <>
                      <p>{t(prepared.kind === "grow" ? "builder.grownShelfReady" : "builder.newShelfReady", { title: prepared.title })}</p>
                      {prepared.releaseId !== null && <DiscogsAttribution href={releaseUrl(prepared.releaseId)} />}
                    </>
                  ) : (
                    t(prepared.kind === "grow" ? "builder.grownShelfReadyNoRecord" : "builder.newShelfReadyNoRecord")
                  )}
                </Banner>
              </div>
              {shelf}
            </Fragment>
          );
        })}

        {furniture.length === 0 && <Banner tone="warning">{t("builder.addOne")}</Banner>}

        <TemplatePicker onAdd={add} />
      </section>

      <RoomCard
        fills={fills}
        slackPct={draft.settings.slackPct}
        thickness={thickness}
        importing={app.syncJob?.items_total ? { done: app.syncJob.items_done, total: app.syncJob.items_total } : null}
        onSlack={setSlack}
        onThickness={(v) => setDraft((d) => ({ ...d, settings: { ...d.settings, thicknessByFormat: v } }))}
        onTyping={setTyping}
      />

      <SortOrder
        levels={draft.settings.sortLevels}
        ignoreArticles={draft.settings.ignoreArticles}
        onLevel={setLevel}
        onIgnoreArticles={(v) => setDraft((d) => ({ ...d, settings: { ...d.settings, ignoreArticles: v } }))}
      />

      {hasMap && !editing ? (
        // Nothing to save: generating again only lays the map out from scratch, so the button stays quiet.
        <div className="flex justify-end">
          <button type="button" data-generate-map disabled={!canGenerate || app.busy} onClick={openPreview} className={btnSecondary}>
            {t("builder.generate")}
          </button>
        </div>
      ) : (
        <div
          ref={measureBar}
          data-setup-bar
          className="sticky bottom-0 -mx-4 flex flex-col gap-1.5 border-t border-divider/60 bg-wall/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6"
        >
          {confirmDiscard ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-ink">{t("builder.discardTitle")}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    // The map comes back: focus goes to its tab, as after generating it.
                    passFocus(e.currentTarget, () => document.querySelector<HTMLElement>('[data-view-tab="map"]'));
                    setConfirmDiscard(false);
                    onCancel();
                  }}
                  className={btnPrimarySm}
                >
                  {t("builder.discard")}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={(e) => {
                    passFocus(e.currentTarget, () => cancelButton.current);
                    setConfirmDiscard(false);
                  }}
                  className={btnSecondarySm}
                >
                  {t("builder.keepEditing")}
                </button>
              </div>
            </div>
          ) : (
            <>
              {hasMap && (
                <p className="flex items-center gap-2 text-sm text-ink">
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-mustard" />
                  {t("builder.unsaved")}
                </p>
              )}
              {/* Why the button is greyed out. */}
              {!named && <p className="text-sm font-semibold text-warning">{t("builder.namesNeeded")}</p>}
              <div className="flex gap-2">
                <button type="button" data-generate-map disabled={!canGenerate || app.busy} onClick={openPreview} className={`${btnPrimary} flex-1`}>
                  {t("builder.generate")}
                </button>
                {hasMap && (
                  <button ref={cancelButton} type="button" onClick={() => (editing ? setConfirmDiscard(true) : onCancel())} className={btnSecondary}>
                    {t("common.cancel")}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {preview && (
        // While it saves, it stays open (Escape, the backdrop, Close, and Back wait): the answer, saved or not, is said here.
        <Sheet title={preview.hasMap ? t("builder.recomputeTitle") : t("builder.generateTitle")} onClose={closePreview} locked={app.busy}>
          <div className="flex flex-col gap-3 text-sm text-ink">
            {preview.hasMap ? (
              <p>{preview.changed === 0 ? t("builder.willChangeNone") : t("builder.willChange", { count: preview.changed })}</p>
            ) : records.length === 0 ? (
              // Started from scratch: nothing to place, the shelf waits for its first record.
              <p>{t("builder.willPlaceNone")}</p>
            ) : (
              <p>{t("builder.willPlace", { count: preview.placed })}</p>
            )}
            {preview.hasMap && preview.changed > 0 && <p>{t("builder.moveThem")}</p>}
            {/* Records with no shelf of their kind: more capacity wouldn't help them. */}
            {preview.unshelved.map((u) => (
              <Banner key={u.media} tone="warning">
                {u.sections.length > 0
                  ? t(`builder.outsideSections.${u.media}`, { count: u.count, sections: sectionNames(u.sections, locale, list) })
                  : t(`builder.noShelf.${u.media}`, { count: u.count })}
              </Banner>
            ))}
            {preview.leftover > 0 && <Banner tone="warning">{t("builder.leftover", { count: preview.leftover })}</Banner>}
            {preview.slackReduced && preview.leftover === 0 && <Banner tone="warning">{t("builder.slackReduced")}</Banner>}
            {saveFailed && (
              <Banner tone="warning" role="alert">
                {t("builder.saveFailed")}
              </Banner>
            )}
            <div className="flex gap-2">
              {/* It keeps focus while the shelves save (every other button waits, disabled): the answer is said from here. */}
              <button
                type="button"
                {...waitingButton(app.busy, async () => {
                  setSaveFailed(false);
                  // Only once it's saved: on a failure the sheet and every edit stay, to try again.
                  if (await app.generateMap(preview.config)) {
                    closePreview();
                    onSaved();
                  } else setSaveFailed(true);
                })}
                className={`${btnPrimary} flex-1`}
              >
                {app.busy ? t("common.saving") : preview.hasMap ? t("builder.recompute") : t("builder.generateShort")}
              </button>
              <button type="button" disabled={app.busy} onClick={closePreview} className={btnSecondary}>
                {t("common.back")}
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/**
 * What every shelf shares, always in view: the free space to leave, whether
 * double albums take two places, and how full each format would be with the
 * shelves as they're being edited. With thickness by format, records and the
 * places they take are told apart.
 */
function RoomCard({
  fills,
  slackPct,
  thickness,
  importing,
  onSlack,
  onThickness,
  onTyping,
}: {
  fills: GroupFill[];
  slackPct: number;
  thickness: boolean;
  importing: { done: number; total: number } | null;
  onSlack: (v: number) => void;
  onThickness: (v: boolean) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <section className={`${card} flex flex-col gap-3.5 p-[18px]`} aria-labelledby="room-heading" data-room>
      <h2 id="room-heading" className="font-display text-lg text-ink">
        {t("builder.room")}
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor="free-space" className="text-sm text-muted">
          {t("builder.freeSpace")}
        </label>
        <span className="flex items-center gap-2 text-ink">
          <NumberField
            id="free-space"
            value={slackPct}
            min={0}
            max={50}
            onTyping={onTyping}
            onCommit={(slack) => slack !== null && onSlack(slack)}
            describedBy="free-space-hint"
            className={`${control} w-24`}
          />
          <span aria-hidden>%</span>
        </span>
        <p id="free-space-hint" className="text-xs text-muted">
          {t("builder.freeSpaceHint")}
        </p>
      </div>
      <label className="flex items-start gap-2 text-sm text-ink max-sm:min-h-11">
        <input type="checkbox" checked={thickness} onChange={(e) => onThickness(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-ink" />
        {t("builder.thickness")}
      </label>
      <div className="grid gap-2.5" aria-live="polite">
        {importing && <p className="text-sm text-muted">{t("builder.importing", { done: importing.done, total: importing.total })}</p>}
        {fills.map((g) => (
          <FillMeter key={g.media} fill={g} thickness={thickness} slackPct={slackPct} />
        ))}
      </div>
    </section>
  );
}

/** How full one format group would be: a sentence, a meter, and what won't fit or has no shelf. */
function FillMeter({ fill: g, thickness, slackPct }: { fill: GroupFill; thickness: boolean; slackPct: number }) {
  const { t, locale, list } = useI18n();
  const media = t(`media.${g.media}`);
  const over = g.wontFit > 0;
  const text =
    g.places === 0
      ? t("builder.fillNoShelf", { media, count: g.noShelf })
      : g.records === 0
        ? t("builder.fillEmpty", { media, count: g.places })
        : thickness
          ? t("builder.fillTaken", { media, count: g.records, taken: t("map.places", { count: g.taken }), pct: g.pct, total: g.places })
          : t("builder.fill", { media, count: g.records, pct: g.pct, places: t("map.places", { count: g.places }) });
  return (
    <div className="grid gap-1 text-sm text-ink">
      <div>{text}</div>
      {/* No places, nothing to fill: no meter, and no "won't fit" (a shelf is missing, not room). */}
      {g.places > 0 && (
        <div className="h-3 overflow-hidden rounded-[6px] bg-meter-track shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)]" aria-hidden>
          <div className="h-full" style={{ width: `${Math.min(100, g.pct)}%`, background: over ? "var(--color-mustard)" : "var(--gradient-meter)" }} />
        </div>
      )}
      {over && (
        <p className="font-semibold text-warning">
          {/* With thickness by format it's places that are missing, not records. */}
          {t(thickness ? "builder.wontFitPlaces" : "builder.wontFit", { count: g.wontFit, slack: slackPct })}
        </p>
      )}
      {g.places > 0 && g.noShelf > 0 && (
        <p className="font-semibold text-warning">{t(`builder.outsideSections.${g.media}`, { count: g.noShelf, sections: sectionNames(g.sections, locale, list) })}</p>
      )}
    </div>
  );
}

/**
 * A saved or suggested shelf, closed: a small drawing, its name (up to two
 * lines, never cut to a letter), what it holds and how many compartments, and
 * its actions, which get a row of their own on phones.
 */
function ShelfCard({
  furniture: f,
  first,
  last,
  onEdit,
  onMove,
  onRemove,
}: {
  furniture: FurnitureConfig;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  /** Up (-1) or down (+1), from the arrow pressed. */
  onMove: (delta: -1 | 1, button: HTMLElement) => void;
  onRemove: () => void;
}) {
  const { t, locale, list } = useI18n();
  const holds = shelfHolds(f);
  // The name already carries the size: the line says what it holds and how many compartments (cubes, on CD shelves built from cubes).
  const units = openUnits(f);
  const media = t(`media.${f.media}`);
  const counted = t(units.unit === "cube" ? "builder.cardLineCubes" : "builder.cardLine", { media, count: units.count });
  const line = f.section ? t("builder.cardSection", { line: counted, section: sectionNames([f.section], locale, list) }) : counted;
  return (
    <article
      id={`shelf-card-${f.key}`}
      className={`${card} grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 p-3 sm:grid-cols-[72px_minmax(0,1fr)_auto_auto]`}
      aria-label={f.name.trim() || t("builder.nameMissing")}
    >
      <span className="flex justify-center">
        <MiniFurniture
          rows={f.rows}
          cols={f.cols}
          blocked={f.compartments.filter((c) => c.status === "blocked").map((c) => `${c.row}:${c.col}`)}
          box={isBoxTemplate(f.template)}
          perCube={rowsPerCube(f.template, f.media)}
        />
      </span>
      <div className="min-w-0">
        {f.name.trim() ? (
          <p className="line-clamp-2 font-display text-lg leading-snug text-ink [overflow-wrap:anywhere]">{f.name}</p>
        ) : (
          <p className="text-sm font-semibold text-warning">{t("builder.nameMissing")}</p>
        )}
        <p className="text-sm text-muted">{line}</p>
      </div>
      <p className="text-right font-display text-sm text-ink tabular-nums">{t("builder.holds", { count: holds.places })}</p>
      <div className="col-span-full flex items-center justify-end gap-1 sm:col-span-1">
        <button id={`edit-shelf-${f.key}`} type="button" onClick={onEdit} className={btnSecondarySm}>
          {t("builder.edit")}
        </button>
        <button
          id={`move-up-${f.key}`}
          type="button"
          aria-label={t("builder.moveUp", { name: f.name })}
          disabled={first}
          onClick={(e) => onMove(-1, e.currentTarget)}
          className={`${btnSecondarySm} px-3`}
        >
          ↑
        </button>
        <button
          id={`move-down-${f.key}`}
          type="button"
          aria-label={t("builder.moveDown", { name: f.name })}
          disabled={last}
          onClick={(e) => onMove(1, e.currentTarget)}
          className={`${btnSecondarySm} px-3`}
        >
          ↓
        </button>
        <button type="button" aria-label={t("builder.remove", { name: f.name })} onClick={onRemove} className={`${btnDangerSm} ml-2 px-3`}>
          ✕
        </button>
      </div>
    </article>
  );
}

/**
 * The shelf being created or edited: what shapes it (name, template, format,
 * rows, columns), the drawing to tap, then what it holds (live) and the rest
 * of its settings. On phones the drawing comes right after the fields that
 * change it; from 900 px up it stands to the right of both cards.
 */
function ShelfBuilder({
  furniture: f,
  sectionOptions,
  all,
  fills,
  thickness,
  onChange,
  onTyping,
  onClose,
}: {
  furniture: FurnitureConfig;
  sectionOptions: { genres: string[] };
  all: FurnitureConfig[];
  fills: GroupFill[];
  thickness: boolean;
  onChange: (change: (f: FurnitureConfig) => FurnitureConfig) => void;
  onTyping: (typing: boolean) => void;
  onClose: () => void;
}) {
  const { t, n, locale } = useI18n();
  const [tapMode, setTapMode] = useState<"block" | "capacity">("block");
  const [editing, setEditing] = useState<{ row: number; col: number } | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  // The capacity field opens above the drawing: all of it in view (its Done and its hint too), above the sticky bar.
  useEffect(() => {
    if (editing) editor.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);
  const id = `shelf-${f.key}`;
  const holds = shelfHolds(f);
  // This shelf has a section, and records of its format outside the sections have nowhere to go.
  const noRest = !!f.section && (fills.find((g) => g.media === f.media)?.noShelf ?? 0) > 0;
  const editingCell = editing ? f.compartments.find((c) => c.row === editing.row && c.col === editing.col) : undefined;
  const perCube = rowsPerCube(f.template, f.media);

  const tap = (row: number, col: number) => {
    if (tapMode === "capacity") {
      setEditing({ row, col });
      return;
    }
    onChange((x) => ({
      ...x,
      compartments: x.compartments.map((c) => (c.row === row && c.col === col ? { ...c, status: c.status === "blocked" ? "available" : "blocked" } : c)),
    }));
  };
  /** Closes the capacity field: focus goes back to the compartment it was for. */
  const closeEditor = () => {
    const at = editing;
    setEditing(null);
    if (!at) return;
    requestAnimationFrame(() =>
      document.getElementById(id)?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(`b:${at.row}:${at.col}`)}"] [role="button"]`)?.focus(),
    );
  };

  // CDs stand in two rows per cube: changeMedia splits or joins the rows.
  // A name that changes with the size stays unique among the shelves.
  const otherNames = all.filter((o) => o.key !== f.key).map((o) => o.name);
  const unique = (before: FurnitureConfig, next: FurnitureConfig) => (next.name === before.name ? next : { ...next, name: uniqueShelfName(next.name, otherNames) });
  // What a smaller size dropped (blocked cubes, own capacities), so growing the shelf again brings it back.
  const dropped = useRef(new Map<string, CompartmentConfig>());
  const resize = (rows: number, cols: number) => {
    for (const c of f.compartments) if (c.row >= rows || c.col >= cols) dropped.current.set(`${c.row}:${c.col}`, c);
    const remembered = new Map(dropped.current);
    onChange((x) => unique(x, resizeAndRename(x, rows, cols, remembered)));
  };
  const setMedia = (media: ShelfMedia) => {
    // Rows of CDs and rows of cubes don't match: what was dropped no longer applies.
    dropped.current.clear();
    onChange((x) => {
      const next = changeMedia(x, media);
      return unique(x, { ...next, name: renameForSize(x.name, sizeLabel(x), sizeLabel(next)) });
    });
  };

  // With thickness by format the shelf's capacity is in places (a double album takes two), so the totals say places.
  const unit = (count: number) => (thickness ? t("map.places", { count }) : t("common.records", { count }));
  const arithmetic =
    holds.overrides > 0
      ? t("builder.arithmeticMixed", { count: holds.open, open: holds.open, overrides: t("builder.ownCapacity", { count: holds.overrides }) })
      : t("builder.arithmetic", { count: holds.open, open: holds.open, capacity: unit(f.defaultCapacity) });
  const total = thickness ? t("builder.thisHoldsPlaces", { count: holds.places }) : t(`builder.thisHolds.${f.media}`, { count: holds.places });

  return (
    <article
      id={id}
      className="scroll-mt-4 grid items-start gap-[22px] min-[900px]:grid-cols-2 min-[900px]:grid-rows-[auto_1fr]"
      aria-labelledby={`${id}-title`}
    >
      {/* What gives the shelf its shape: the drawing comes right after these on phones. */}
      <div className={`${card} flex flex-col gap-3.5 p-[18px] min-[900px]:col-start-1 min-[900px]:row-start-1`}>
        <div className="flex items-start justify-between gap-2">
          <h3 id={`${id}-title`} tabIndex={-1} className="font-display text-lg text-ink">
            {f.name.trim() || t("builder.newShelf")}
          </h3>
          <button type="button" onClick={onClose} className={btnSecondarySm}>
            {t("common.done")}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={`${field} col-span-2`}>
            {t("builder.name")}
            <input
              value={f.name}
              maxLength={60}
              aria-invalid={!f.name.trim()}
              aria-describedby={f.name.trim() ? undefined : `${id}-name-missing`}
              onChange={(e) => onChange((x) => ({ ...x, name: e.target.value }))}
              // Left empty, it gets its automatic name back ("Cube shelf 4×4"): a shelf always has a name.
              onBlur={() => !f.name.trim() && onChange((x) => (x.name.trim() ? x : { ...x, name: uniqueShelfName(automaticName(t, x), otherNames) }))}
              className={control}
            />
            {!f.name.trim() && (
              <span id={`${id}-name-missing`} className="text-xs font-semibold text-warning">
                {t("builder.nameMissing")}
              </span>
            )}
          </label>
          {/* On phones each select gets the card's full width, so a long name isn't cut ("Estante de nichos 4×4"). */}
          <label className={`${field} col-span-2 sm:col-span-1`}>
            {t("builder.template")}
            <select
              value={f.template}
              onChange={(e) => {
                const id = e.target.value as TemplateId;
                dropped.current.clear();
                onChange((x) => unique(x, withTemplate(t, x, id)));
              }}
              className={select}
            >
              {TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {/* The shelf's own template, once resized, is named by its kind alone ("Tower"), so it never contradicts the size in the shelf's name. */}
                  {tpl.id === f.template ? templateLabel(t(`templates.${tpl.id}`), f) : t(`templates.${tpl.id}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={`${field} col-span-2 sm:col-span-1`}>
            {t("builder.holdsLabel")}
            <select value={f.media} onChange={(e) => setMedia(e.target.value as ShelfMedia)} className={select}>
              {(["lp", "single", "cd"] as const).map((m) => (
                <option key={m} value={m}>
                  {t(`media.${m}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            {/* On CD shelves built from cubes, rows are counted in cubes, as at the shelf; each cube holds two rows of CDs. */}
            {perCube === 2 ? t("builder.cubeRows") : t("builder.rows")}
            <NumberField
              value={Math.ceil(f.rows / perCube)}
              min={1}
              max={MAX_CUBE_ROWS}
              onTyping={onTyping}
              onCommit={(rows) => rows !== null && resize(rows * perCube, f.cols)}
            />
          </label>
          <label className={field}>
            {t("builder.cols")}
            <NumberField value={f.cols} min={1} max={MAX_COLS} onTyping={onTyping} onCommit={(cols) => cols !== null && resize(f.rows, cols)} />
          </label>
          {perCube === 2 && <p className="col-span-2 -mt-1 text-xs text-muted">{t("builder.cdRows")}</p>}
        </div>
      </div>

      {/* The drawing to tap: blocked compartments and the order records flow in. */}
      <div className="flex min-w-0 flex-col gap-2 min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">{tapMode === "block" ? t("builder.tapToBlockHint") : t("builder.tapCapacityHint")}</p>
          <div className="flex rounded-pill border border-input-line bg-paper p-0.5 text-sm" role="group" aria-label={t("builder.tapMode")}>
            {(["block", "capacity"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={tapMode === m}
                onClick={() => {
                  setTapMode(m);
                  setEditing(null);
                }}
                className={`rounded-pill px-3.5 py-2.5 font-semibold ${hitArea} ${tapMode === m ? "bg-ink text-paper" : "text-muted"}`}
              >
                {t(m === "block" ? "builder.tapBlock" : "builder.tapCapacity")}
              </button>
            ))}
          </div>
        </div>
        {editing && editingCell && (
          <div ref={editor} className={`${card} flex flex-wrap items-end gap-2 p-3 text-sm`}>
            <label className={field}>
              {t("builder.capacityOf", { place: slotPlace(editing, f, t) })}
              <NumberField
                key={`${editing.row}:${editing.col}`}
                value={editingCell.capacity ?? null}
                min={1}
                max={1000}
                allowEmpty
                autoFocus
                onTyping={onTyping}
                placeholder={String(f.defaultCapacity)}
                describedBy={`${id}-capacity-empty`}
                onCommit={(value) =>
                  onChange((x) => ({
                    ...x,
                    compartments: x.compartments.map((c) => (c.row === editing.row && c.col === editing.col ? { ...c, capacity: value } : c)),
                  }))
                }
                className={`${control} w-28`}
              />
            </label>
            <button type="button" onClick={closeEditor} className={btnSecondarySm}>
              {t("common.done")}
            </button>
            <p id={`${id}-capacity-empty`} className="w-full text-xs text-muted">
              {t("builder.capacityEmpty", { count: n(f.defaultCapacity) })}
            </p>
          </div>
        )}
        <PreviewFurniture furniture={f} onTap={tap} editing={editing} places={holds.places} tapMode={tapMode} />
      </div>

      {/* What it holds, live, and the rest of its settings. */}
      <div className={`${card} flex flex-col gap-3.5 p-[18px] min-[900px]:col-start-1 min-[900px]:row-start-2`}>
        <p className="surface-walnut m-0 rounded-[4px] px-3.5 py-3" aria-live="polite">
          <strong className="block font-display text-[22px] font-normal">{total}</strong>
          <span className="text-[13px] opacity-85">{holds.blocked > 0 ? t("builder.withBlocked", { text: arithmetic, count: holds.blocked }) : arithmetic}</span>
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className={`${field} col-span-2 sm:col-span-1`}>
            {t("builder.perCompartment")}
            <NumberField
              value={f.defaultCapacity}
              min={1}
              max={1000}
              onTyping={onTyping}
              onCommit={(capacity) => capacity !== null && onChange((x) => ({ ...x, defaultCapacity: capacity }))}
            />
          </label>
          {/* The only way to match the map to the real shelf: the capacity is an estimate. */}
          <p className="col-span-2 -mt-1 text-xs text-muted">{t("builder.capacityHint")}</p>
          <label className={`${field} col-span-2`}>
            {t("builder.section")}
            <select value={f.section ?? ""} onChange={(e) => onChange((x) => ({ ...x, section: e.target.value || null }))} className={select}>
              <option value="">{t("builder.sectionNone")}</option>
              {sectionOptions.genres.map((g) => (
                <option key={`genre:${g}`} value={`genre:${g}`}>
                  {t("builder.sectionGenre", { name: genreName(locale, g) })}
                </option>
              ))}
            </select>
            {f.section && <span className="text-xs">{t("builder.sectionHint")}</span>}
            {noRest && <span className="text-xs font-semibold text-warning">{t("builder.sectionNoRest")}</span>}
          </label>
          <fieldset className={`${field} col-span-2`}>
            <legend className="mb-1">{t("builder.readIt")}</legend>
            {/* On phones each choice is a row 44 px tall, so a finger doesn't pick the other one (it changes where every record goes). */}
            <div className="flex flex-col text-ink sm:flex-row sm:flex-wrap sm:gap-x-4 sm:gap-y-1">
              {(["rows", "columns"] as const).map((tr) => (
                <label key={tr} className="flex min-h-11 items-center gap-2 sm:min-h-0 sm:gap-1.5">
                  <input type="radio" name={`${id}-traversal`} checked={f.traversal === tr} onChange={() => onChange((x) => ({ ...x, traversal: tr }))} className="size-4 accent-ink" />
                  {t(tr === "rows" ? "builder.byRows" : "builder.byColumns")}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>
    </article>
  );
}

/**
 * The shelf as walnut furniture, numbered in the order records flow, so you
 * can check it matches how you read it. Compartments never get narrower than
 * about 36 px: a wide shelf scrolls sideways instead of turning into dots.
 */
function PreviewFurniture({
  furniture: f,
  onTap,
  editing,
  places,
  tapMode,
}: {
  furniture: FurnitureConfig;
  onTap: (row: number, col: number) => void;
  editing: { row: number; col: number } | null;
  places: number;
  tapMode: "block" | "capacity";
}) {
  const { t } = useI18n();
  const order = flowOrder(f);
  const aspect = compartmentAspect(f.template, f.media);
  const byPosition = new Map(f.compartments.map((c) => [`${c.row}:${c.col}`, c]));

  const compartment = (row: number, col: number): CompartmentProps => {
    const c = byPosition.get(`${row}:${col}`) ?? { row, col, status: "available" as const, capacity: null };
    const blocked = c.status === "blocked";
    const label = builderCellLabel({ place: slotPlace(c, f, t), blocked, capacity: c.capacity, order: order.get(`${c.row}:${c.col}`) ?? null }, t);
    const common = { aspect, interactive: true, ariaLabel: label, onActivate: () => onTap(c.row, c.col), plate: null, dataSlot: `b:${c.row}:${c.col}` };
    if (blocked) return { ...common, blocked: t("map.blocked"), ariaPressed: tapMode === "block" ? true : undefined };
    return {
      ...common,
      found: editing?.row === c.row && editing?.col === c.col,
      ariaPressed: tapMode === "block" ? false : undefined,
      children: (
        <>
          {/* On a badge like the capacity's, so the number reads on the wood (its name says it too). */}
          <span className="absolute top-1 left-1 rounded-[3px] bg-(--color-badge) px-1 text-2xs text-on-walnut tabular-nums">{order.get(`${c.row}:${c.col}`)}</span>
          {c.capacity !== null && (
            <span className="absolute right-1 bottom-1 rounded-[3px] bg-(--color-badge) px-1 text-2xs text-on-walnut tabular-nums">{c.capacity}</span>
          )}
        </>
      ),
    };
  };

  return (
    <div className="overflow-x-auto">
      <Furniture cols={f.cols} title={t("builder.preview")} aside={t("map.places", { count: places })} maxCell={110} minCell={36}>
        {shelfCells(f.rows, f.cols, rowsPerCube(f.template, f.media), compartment)}
      </Furniture>
    </div>
  );
}

/**
 * A tiny walnut drawing of a template: its grid, blocked cells, and legs. On
 * CD shelves built from cubes (`perCube` 2) it draws the cubes, each split by
 * the insert's board into its two rows of CDs. Every drawing fits the same
 * box (miniSize), however wide the shelf.
 */
function MiniFurniture({ rows, cols, blocked = [], box = false, perCube = 1 }: { rows: number; cols: number; blocked?: string[]; box?: boolean; perCube?: 1 | 2 }) {
  const cubeRows = Math.ceil(rows / perCube);
  const { gap, width: w, height: h } = miniSize(cubeRows, cols, box ? 1.25 : 1);
  const part = (row: number, col: number) => (blocked.includes(`${row}:${col}`) ? "bg-walnut-blocked" : "surface-interior");
  return (
    <span aria-hidden className="relative inline-block shrink-0 pb-2" style={{ width: w }}>
      <span className="surface-walnut grid rounded-[2px] p-1" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, height: h, gap }}>
        {Array.from({ length: cubeRows * cols }, (_, i) => {
          const row = Math.floor(i / cols) * perCube;
          const col = i % cols;
          if (perCube === 1) return <span key={i} className={part(row, col)} />;
          return (
            <span key={i} className="grid grid-rows-2 gap-px">
              <span className={part(row, col)} />
              {row + 1 < rows ? <span className={part(row + 1, col)} /> : <span />}
            </span>
          );
        })}
      </span>
      <span className="absolute bottom-0 left-1.5 h-2 w-1 -skew-x-[8deg] rounded-b-sm" style={{ background: "var(--gradient-leg)" }} />
      <span className="absolute right-1.5 bottom-0 h-2 w-1 skew-x-[8deg] rounded-b-sm" style={{ background: "var(--gradient-leg)" }} />
    </span>
  );
}

/** "Add a shelf": every template drawn as small walnut furniture, all standing on one floor so their names line up. */
function TemplatePicker({ onAdd }: { onAdd: (id: TemplateId) => void }) {
  const { t } = useI18n();
  return (
    <div className={`${card} flex flex-col gap-3 p-4`}>
      <h3 className="font-display text-lg text-ink">{t("builder.addShelf")}</h3>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {TEMPLATES.map((tpl) => (
          <li key={tpl.id}>
            <button
              type="button"
              onClick={() => onAdd(tpl.id)}
              className="flex h-full w-full flex-col items-center gap-2 rounded-card border border-input-line bg-paper px-2 py-3 text-center hover:border-ink"
            >
              <span className="flex h-20 items-end justify-center">
                <MiniFurniture rows={tpl.rows} cols={tpl.cols} box={tpl.kind === "box"} />
              </span>
              <span className="text-sm font-semibold text-ink">{t(`templates.${tpl.id}`)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SortOrder({
  levels,
  ignoreArticles,
  onLevel,
  onIgnoreArticles,
}: {
  levels: SortLevel[];
  ignoreArticles: boolean;
  onLevel: (i: number, v: SortLevel | "") => void;
  onIgnoreArticles: (v: boolean) => void;
}) {
  const { t } = useI18n();
  // Sorted by artist last, an artist's records go by year: pressings of one album land apart unless title comes next.
  const suggestTitle = suggestTitleLevel(levels);
  return (
    <section className={`${card} flex flex-col gap-3 p-[18px]`} aria-labelledby="order-heading">
      <h2 id="order-heading" className="font-display text-lg text-ink">
        {t("builder.sortOrder")}
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <label key={i} className={field}>
            {i === 0 ? t("builder.firstBy") : t("builder.thenBy")}
            <select value={levels[i] ?? ""} disabled={i > levels.length} onChange={(e) => onLevel(i, e.target.value as SortLevel | "")} className={select}>
              {i > 0 && <option value="">{t("builder.none")}</option>}
              {SORT_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`levelNames.${l}`)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted">
        {t("builder.ties")} {t("builder.tiesYear")}
        {suggestTitle && ` ${t("builder.tiesTitle", { thenBy: t("builder.thenBy"), title: t("levelNames.title") })}`}
      </p>
      <label className="flex items-center gap-2 text-sm text-ink max-sm:min-h-11">
        <input type="checkbox" checked={ignoreArticles} onChange={(e) => onIgnoreArticles(e.target.checked)} className="size-4 shrink-0 accent-ink" />
        {t("builder.ignoreArticles")}
      </label>
    </section>
  );
}
