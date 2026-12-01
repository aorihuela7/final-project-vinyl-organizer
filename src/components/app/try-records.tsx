"use client";

import { useId } from "react";
import type { TryArtist } from "@/lib/try-records";
import { useI18n } from "@/i18n/client";
import { hitArea } from "../ui";
import { DiscogsAttribution } from "./discogs-attribution";

/** Quieter than the page's actions: a thin line, small text (a 44 px tap area on phones). */
const chip = `inline-flex items-center rounded-pill border border-input-line bg-transparent px-3 py-1.5 text-[13px] leading-tight text-ink hover:border-ink hover:bg-ink/5 ${hitArea}`;

/**
 * "Try:" before anything is chosen: the artists with the most records here
 * and "Show me a random record", each opening a record the way a search pick
 * does. Nothing for an empty shelf.
 */
export function TryRecords({
  artists,
  onPick,
  pickRandom,
  centered = false,
  className = "",
}: {
  artists: TryArtist[];
  /** `keyboard`: pressed with the keyboard (the record card can take focus). */
  onPick: (id: string, keyboard: boolean) => void;
  /** Any record on the map. */
  pickRandom: () => string | null;
  /** Centered under the search where the search row is (phones), left-aligned from 700 px. */
  centered?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const label = useId();
  if (artists.length === 0) return null;
  return (
    <div className={`flex flex-col gap-1 ${centered ? "items-center min-[700px]:items-start" : "items-start"} ${className}`}>
      <div role="group" aria-labelledby={label} className={`flex flex-wrap items-center gap-1.5 ${centered ? "justify-center min-[700px]:justify-start" : ""}`}>
        <span id={label} className="text-[13px] text-muted">
          {t("record.try")}
        </span>
        {artists.map((a) => (
          // A click has a detail of 1 or more; Enter or Space on the button, 0.
          <button key={a.recordId} type="button" onClick={(e) => onPick(a.recordId, e.detail === 0)} className={chip}>
            {a.name}
          </button>
        ))}
        <button
          type="button"
          onClick={(e) => {
            const id = pickRandom();
            if (id) onPick(id, e.detail === 0);
          }}
          className={chip}
        >
          {t("record.random")}
        </button>
      </div>
      {/* The artists' names are Discogs data. */}
      <DiscogsAttribution />
    </div>
  );
}
