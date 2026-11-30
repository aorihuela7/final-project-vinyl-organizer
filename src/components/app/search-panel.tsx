"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { displayArtist } from "@/lib/layout";
import { SEARCH_LIMIT, searchRecords, shelfRank } from "@/lib/search";
import { offMapText, slotTitle } from "@/lib/shelf/describe";
import { localizePlaceName } from "@/lib/shelf/localize";
import { mediaInShelfOrder, offMapReasons, type MediaView, type ShelfConfig, type StoredRecord, type TempLocation } from "@/lib/shelf/model";
import { BRING_UP_BELOW_PX, listMaxHeight, roomBelow } from "@/lib/visual/list-room";
import { scrollBehavior } from "@/lib/motion";
import { useI18n } from "@/i18n/client";
import { btnSecondary } from "../ui";
import { Cover } from "./cover";
import { DiscogsAttribution } from "./discogs-attribution";
import { findLocation } from "./record-details";

/** How long the count of results waits for typing to pause before it's read out. */
const ANNOUNCE_DELAY_MS = 700;

/**
 * Instant search over the whole collection, ignoring accents and case. A
 * combobox: arrow keys move through the results (equal matches in shelf
 * order), Enter picks, Escape closes the list and a second Escape clears the
 * text. The list also closes when focus or a press leaves the search, and
 * opens again on focus or typing.
 */
export function SearchPanel({
  records,
  views,
  config,
  locations = [],
  placeholder,
  onPick,
}: {
  records: StoredRecord[];
  views: MediaView[];
  config: ShelfConfig;
  locations?: TempLocation[];
  /** Also its label. "…in your collection" by default; a guest searches the owner's shelf. */
  placeholder?: string;
  /** `keyboard`: picked with Enter (the record card can take focus). */
  onPick: (id: string, keyboard: boolean) => void;
}) {
  const tr = useI18n();
  const { t } = tr;
  const label = placeholder ?? t("search.placeholder");
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where the pointer last was over the list: a result turns active only when the pointer really moves, not when the list scrolls under it.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Whether the list may show: Escape, a press outside, or focus leaving close it; focus or typing opens it again.
  const [expanded, setExpanded] = useState(false);
  // Equal matches follow the shelf: the format groups in the map's order, then each record's place.
  const rank = useMemo(
    () => shelfRank(mediaInShelfOrder(config.furniture).map((media) => views.find((v) => v.media === media)?.index.positionOf ?? new Map<string, number>())),
    [views, config.furniture],
  );
  const { results, total } = useMemo(() => searchRecords(records, query, { limit: SEARCH_LIMIT, rank }), [records, query, rank]);
  const reasonOf = useMemo(() => offMapReasons(views), [views]);
  const typed = query.trim();
  const open = expanded && typed.length > 0;
  const listShown = open && results.length > 0;
  const more = total > results.length ? t("search.more", { count: total, shown: results.length }) : null;

  // How tall the list may be: the room between the field and the bottom of the screen, which banners (pushing the
  // search down) and a phone's keyboard make small. Measured while it's open, before it's painted.
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    // Too little room on a phone: the field comes up to the top of the screen once, as the username field does.
    let broughtUp = false;
    let frame = 0;
    const measure = () => {
      const box = field.current?.getBoundingClientRect();
      if (!box) return;
      const viewport = window.visualViewport;
      const room = roomBelow(box.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight);
      setMaxHeight(listMaxHeight(room, Math.round(window.innerHeight * 0.6)));
      if (!broughtUp && room < BRING_UP_BELOW_PX && window.matchMedia("(max-width: 639.98px)").matches) {
        broughtUp = true;
        field.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
      }
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const viewport = window.visualViewport;
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    viewport?.addEventListener("resize", soon);
    viewport?.addEventListener("scroll", soon);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      viewport?.removeEventListener("resize", soon);
      viewport?.removeEventListener("scroll", soon);
    };
  }, [open]);

  // Read out once typing pauses: how many records match, or that none does.
  const status = !open ? "" : results.length === 0 ? t("search.noMatch", { query: typed }) : (more ?? t("search.count", { count: total }));
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(status), status ? ANNOUNCE_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [status]);

  // A press anywhere else closes the list, even when focus stays in the field (tapping the map on a phone).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setExpanded(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const pick = (recordId: string, keyboard: boolean) => {
    onPick(recordId, keyboard);
    setQuery("");
    setActive(0);
  };

  /** Makes a result active, scrolling the list just enough to show it. */
  const moveTo = (i: number) => {
    setActive(i);
    document.getElementById(`${id}-opt-${i}`)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setExpanded(true);
        return;
      }
      if (results.length > 0) moveTo(e.key === "ArrowDown" ? Math.min(results.length - 1, active + 1) : Math.max(0, active - 1));
    } else if (e.key === "Enter" && listShown && results[active]) {
      e.preventDefault();
      pick(results[active]!.id, true);
    } else if (e.key === "Escape") {
      // The first Escape closes the list and keeps the text; the next one clears it.
      if (open) {
        e.preventDefault();
        setExpanded(false);
      } else if (query) {
        e.preventDefault();
        setQuery("");
        setActive(0);
      }
    }
  };

  const where = (r: StoredRecord) => {
    const loc = findLocation(views, r.id);
    if (loc) {
      const furniture = config.furniture.find((f) => f.key === loc.slot.shelfKey);
      const place = slotTitle(loc.slot, furniture, t);
      const out = r.temp_location_id ? locations.find((l) => l.id === r.temp_location_id) : undefined;
      if (out) return t("temp.searchOut", { location: localizePlaceName(out.name, tr.locale), place });
      return t("search.where", { place, pct: Math.round(loc.fraction * 100) });
    }
    // Off the map: the same reasons as the map's banners.
    const reason = reasonOf(r);
    return reason ? offMapText(reason, tr, "short") : t("search.notOnShelf");
  };

  return (
    // Left-aligned, also where the search row centers what's in it (phones).
    <div
      ref={root}
      className="relative min-w-0 text-left"
      onBlur={(e) => {
        // Focus leaving the search (Tab past it, a click elsewhere) closes the list; moving inside it doesn't.
        if (!root.current?.contains(e.relatedTarget as Node | null)) setExpanded(false);
      }}
    >
      <input
        ref={field}
        id={`${id}-input`}
        type="search"
        role="combobox"
        aria-expanded={listShown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={listShown && results[active] ? `${id}-opt-${active}` : undefined}
        aria-label={label}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setExpanded(true);
          list.current?.scrollTo({ top: 0 });
        }}
        onFocus={() => setExpanded(true)}
        onClick={() => setExpanded(true)}
        onKeyDown={onKeyDown}
        placeholder={label}
        autoComplete="off"
        data-collection-search=""
        // Brought up to the top of a phone's screen with a little room above it.
        className="w-full scroll-mt-3 rounded-[24px] border border-input-line bg-paper px-[18px] py-3 text-base text-ink placeholder:text-[13px] placeholder:text-muted min-[420px]:placeholder:text-base"
      />
      <p role="status" className="sr-only">
        {announced}
      </p>
      {open && (
        // Pressing inside (a result, the list's scrollbar, the attribution) never takes focus from the field.
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-20 mt-1 flex max-h-[60dvh] flex-col overflow-hidden rounded-card bg-paper shadow-sheet"
          style={maxHeight === null ? undefined : { maxHeight }}
        >
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">{t("search.noMatch", { query: typed })}</p>
          ) : (
            <>
              <ul ref={list} id={`${id}-list`} role="listbox" aria-label={t("search.results")} tabIndex={-1} className="min-h-0 overflow-y-auto p-1">
                {results.map((r, i) => (
                  <li
                    key={r.id}
                    id={`${id}-opt-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onPointerMove={(e) => {
                      const last = pointer.current;
                      if (last && last.x === e.clientX && last.y === e.clientY) return;
                      pointer.current = { x: e.clientX, y: e.clientY };
                      if (i !== active) setActive(i);
                    }}
                    onClick={() => pick(r.id, false)}
                    className={`flex cursor-pointer items-center gap-3 rounded-[3px] px-2 py-2 ${i === active ? "bg-mustard-soft outline-2 -outline-offset-2 outline-ink" : ""}`}
                  >
                    <Cover src={r.thumb_url ?? r.cover_url} artist={r.artist} title={r.title} size="sm" decorative />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{displayArtist(r.artist)}</span>
                      <span className="block truncate text-sm text-ink">{r.title}</span>
                      {/* Two lines on a phone, so the place isn't cut before "left". */}
                      <span className="line-clamp-2 text-xs text-muted">{where(r)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {/* Covers, artists, and titles are Discogs data. With more matches than shown, how to reach the rest. */}
              <div className="flex flex-col items-start gap-0.5 border-t border-rule px-4 py-2 text-xs text-muted">
                {more && <p>{more}</p>}
                <DiscogsAttribution />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The search row: the search, the word "or", and "+ Add a new record". One row
 * on larger screens; stacked and centered on phones. `below` goes right under
 * the search on phones, and under the whole row from 700 px.
 */
export function SearchRow({
  records,
  views,
  config,
  locations,
  onPick,
  onAdd,
  below,
}: {
  records: StoredRecord[];
  views: MediaView[];
  config: ShelfConfig;
  locations?: TempLocation[];
  onPick: (id: string, keyboard: boolean) => void;
  onAdd: () => void;
  below?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-1 items-center gap-3 text-center min-[700px]:grid-cols-[minmax(0,1fr)_auto_auto] min-[700px]:text-left" data-tour="search">
      <SearchPanel records={records} views={views} config={config} locations={locations} onPick={onPick} />
      {below && <div className="min-[700px]:order-last min-[700px]:col-span-3">{below}</div>}
      <span className="text-sm text-muted">{t("search.or")}</span>
      <button type="button" onClick={onAdd} className={`${btnSecondary} py-[11px]`} data-tour="add">
        {t("search.addNew")}
      </button>
    </div>
  );
}
