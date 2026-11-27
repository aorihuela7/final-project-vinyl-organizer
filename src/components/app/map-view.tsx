"use client";

import { useMemo, type ReactNode } from "react";
import type { ShelfMedia, Slot } from "@/lib/layout";
import { discsOf, drawingSize, mediaInShelfOrder, toSortSettings, type FurnitureConfig, type MediaView, type ShelfConfig, type StoredRecord } from "@/lib/shelf/model";
import { compartmentLabel, slotPlace } from "@/lib/shelf/describe";
import { compartmentAspect, rowsPerCube } from "@/lib/shelf/templates";
import { plateLabels, plateLines, plateText, type Plate as PlateData } from "@/lib/visual/plates";
import { genreName } from "@/i18n/core";
import { useI18n } from "@/i18n/client";
import { CompartmentDrawing, type DrawingRecord } from "./compartment-drawing";
import { CountBadge, Furniture, Plate, sharedCell, shelfCells, type CompartmentProps, type PlateLineText } from "./furniture";
import { DiscogsAttribution } from "./discogs-attribution";

type Props = {
  config: ShelfConfig;
  views: MediaView[];
  byId: Map<string, StoredRecord>;
  /** The record that was found: its compartment gets the mustard outline and the record turns mustard. */
  foundId: string | null;
  foundSlot: string | null;
  onOpen: (slot: Slot) => void;
  /** A compartment to highlight briefly (after jumping to it from the rail). */
  flashSlot?: string | null;
  /** Rendered above the shelves of each format group (the brass rail). */
  railFor?: (view: MediaView) => ReactNode;
};

/** Kallax cubes are square, boxes (crates, record boxes) a bit wider than tall, and rows of CDs low. */
export function aspectOf(f: Pick<FurnitureConfig, "template" | "media">): number {
  return compartmentAspect(f.template, f.media);
}

export type GroupData = {
  view: MediaView;
  plates: Map<string, PlateData>;
  drawings: Map<string, DrawingRecord[]>;
  slotAt: Map<string, Slot>;
};

/** Plates and drawing inputs for one format group, computed once per data change. */
export function useGroupData(views: MediaView[], config: ShelfConfig, byId: Map<string, StoredRecord>): GroupData[] {
  const { locale, t } = useI18n();
  return useMemo(() => {
    const settings = toSortSettings(config.settings);
    return views.map((view) => {
      const plates = plateLabels(view.index, settings, { noYear: t("map.noYear"), genreName: (g) => genreName(locale, g) });
      const drawings = new Map<string, DrawingRecord[]>();
      for (const [slotId, list] of view.index.bySlot) {
        drawings.set(
          slotId,
          list.map((r) => {
            const stored = byId.get(r.id);
            return {
              id: r.id,
              size: drawingSize(stored, view.media),
              out: !!stored?.temp_location_id,
              places: settings.thicknessByFormat && stored ? discsOf(stored) : 1,
            };
          }),
        );
      }
      const slotAt = new Map<string, Slot>();
      for (const s of view.index.slots) slotAt.set(`${s.shelfKey}:${s.row}:${s.col}`, s);
      return { view, plates, drawings, slotAt };
    });
  }, [views, config.settings, byId, locale, t]);
}

const EMPTY: DrawingRecord[] = [];

/**
 * The map: for each format group, its brass rail and its shelves as walnut
 * furniture. Every compartment shows a drawing of its records, its letters on
 * a brass plate, and how full it is.
 */
export function MapView({ config, views, byId, foundId, foundSlot, onOpen, flashSlot = null, railFor }: Props) {
  const { t, n, locale } = useI18n();
  const groups = useGroupData(views, config, byId);
  const furniture = [...config.furniture].sort((a, b) => a.sortIndex - b.sortIndex);
  // Format groups in the user's order of shelves: a CD shelf moved to the top puts the CDs first.
  const order = mediaInShelfOrder(config.furniture);
  const ordered = [...groups].sort((a, b) => order.indexOf(a.view.media) - order.indexOf(b.view.media));
  const multipleGroups = groups.filter((g) => furniture.some((f) => f.media === g.view.media)).length > 1;
  const genre = (g: string) => genreName(locale, g);
  const genresCount = (count: number) => t("map.genresCount", { count });

  // Every shelf at the same scale, so LPs, singles, and CDs keep their real proportions.
  const cell = sharedCell(Math.max(1, ...furniture.map((f) => f.cols)));

  return (
    <div className="@container flex flex-col gap-2" data-map>
      {ordered.map((group) => {
        const shelves = furniture.filter((f) => f.media === group.view.media);
        if (shelves.length === 0) return null;
        return (
          <section key={group.view.media} aria-label={t(`media.${group.view.media}`)} className="flex flex-col gap-3" data-media={group.view.media}>
            {multipleGroups && <h2 className="font-display text-lg text-ink">{t(`media.${group.view.media}` as const)}</h2>}
            {railFor?.(group.view)}
            <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
              {shelves.map((f) => (
                <ShelfFurniture
                  key={f.key}
                  furniture={f}
                  media={group.view.media}
                  group={group}
                  foundId={foundId}
                  foundSlot={foundSlot}
                  flashSlot={flashSlot}
                  onOpen={onOpen}
                  plateLines={(p) => plateLines(p, genre, genresCount)}
                  plateText={(p) => plateText(p, genre, genresCount).join(", ")}
                  cell={cell}
                  underHeading={multipleGroups}
                  slackPct={config.settings.slackPct}
                  t={t}
                  n={n}
                  locale={locale}
                />
              ))}
            </div>
          </section>
        );
      })}
      <DiscogsAttribution />
    </div>
  );
}

function ShelfFurniture({
  furniture: f,
  media,
  group,
  foundId,
  foundSlot,
  flashSlot,
  onOpen,
  plateLines,
  plateText,
  cell,
  underHeading,
  slackPct,
  t,
  n,
  locale,
}: {
  furniture: FurnitureConfig;
  media: ShelfMedia;
  group: GroupData;
  foundId: string | null;
  foundSlot: string | null;
  flashSlot: string | null;
  onOpen: (slot: Slot) => void;
  plateLines: (p: PlateData) => PlateLineText[];
  /** The plate as it reads on screen, for the compartment's name. */
  plateText: (p: PlateData) => string;
  /** Compartment width shared by every shelf on the map (sharedCell). */
  cell: string;
  /** The group's heading already names what it holds. */
  underHeading: boolean;
  slackPct: number;
  t: ReturnType<typeof useI18n>["t"];
  n: ReturnType<typeof useI18n>["n"];
  locale: ReturnType<typeof useI18n>["locale"];
}) {
  let total = 0;
  let capacity = 0;
  let compartments = 0;
  for (let row = 0; row < f.rows; row++)
    for (let col = 0; col < f.cols; col++) {
      const s = group.slotAt.get(`${f.key}:${row}:${col}`);
      if (s) {
        total += (group.drawings.get(s.id) ?? EMPTY).reduce((n, r) => n + (r.places ?? 1), 0);
        capacity += s.capacity;
        compartments++;
      }
    }
  const aspect = aspectOf(f);
  const section = f.section ? sectionLabel(f.section, (g) => genreName(locale, g)) : "";

  const compartment = (row: number, col: number): CompartmentProps => {
    const slot = group.slotAt.get(`${f.key}:${row}:${col}`);
    if (!slot) return { aspect, blocked: t("map.blocked") };
    const records = group.drawings.get(slot.id) ?? EMPTY;
    const plate = group.plates.get(slot.id);
    // With thickness by format the count is in places (a double album takes 2).
    const count = records.reduce((n, r) => n + (r.places ?? 1), 0);
    const isFound = foundSlot === slot.id;
    // The whole compartment is the button, plate included: its name says the plate as it reads.
    const label = compartmentLabel(
      { place: slotPlace(slot, f, t), plate: plate ? plateText(plate) : null, range: plate?.full ?? null, count, capacity: slot.capacity },
      t,
    );
    return {
      aspect,
      interactive: true,
      found: isFound || flashSlot === slot.id,
      ariaLabel: label,
      onActivate: () => onOpen(slot),
      dataSlot: slot.id,
      plate: plate ? <Plate lines={plateLines(plate)} title={plate.full} /> : <Plate lines={[t("map.empty")]} />,
      children: (
        <>
          <CompartmentDrawing records={records} capacity={slot.capacity} width={100 * aspect} height={100} foundId={isFound ? foundId : null} />
          <CountBadge count={count} capacity={slot.capacity} slackPct={slackPct} long={t("map.badge", { count, capacity: slot.capacity })} short={n(count)} />
        </>
      ),
    };
  };

  return (
    <Furniture
      cols={f.cols}
      maxCell={cell}
      label={f.name}
      title={
        // Under a group heading ("CDs") the shelf's name is enough; on its own it says what it holds.
        underHeading
          ? f.section
            ? t("map.shelfSection", { name: f.name, section })
            : f.name
          : f.section
            ? t("map.shelfTitleSection", { name: f.name, media: t(`mediaHeader.${media}`), section })
            : t("map.shelfTitle", { name: f.name, media: t(`mediaHeader.${media}`) })
      }
      // A single compartment already shows its count in its badge.
      aside={compartments > 1 ? t("map.holdsOf", { count: total, capacity }) : undefined}
    >
      {/* On CD shelves built from cubes, each cube's two rows of CDs are drawn together, so cubes can be counted as at the shelf. */}
      {shelfCells(f.rows, f.cols, rowsPerCube(f.template, f.media), compartment)}
    </Furniture>
  );
}

/** "Jazz" (translated) for "genre:Jazz". */
function sectionLabel(section: string, genre: (g: string) => string): string {
  return genre(section.slice(section.indexOf(":") + 1));
}
