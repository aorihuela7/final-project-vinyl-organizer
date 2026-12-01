"use client";

import type { Move } from "@/lib/layout";
import { artistAndTitle, moveLine } from "@/lib/shelf/describe";
import type { StoredRecord } from "@/lib/shelf/model";
import { useI18n } from "@/i18n/client";

/** The moves to make on the real shelf, numbered: what goes in, what moves where, and what comes off. At most 50 lines. */
export function MoveList({
  moves,
  byId,
  slotName,
  className = "",
}: {
  moves: readonly Move[];
  byId: ReadonlyMap<string, Pick<StoredRecord, "artist" | "title">>;
  slotName: (id: string) => string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <ol className={`list-decimal pl-5 ${className}`}>
      {moves.slice(0, 50).map((m) => {
        const r = byId.get(m.recordId);
        return <li key={m.recordId}>{moveLine(m, r ? artistAndTitle(r) : t("app.recordFallback"), slotName, t)}</li>;
      })}
    </ol>
  );
}

/** A single move as a plain line: a notice with one move says it right away instead of hiding it behind "See the moves". */
export function SingleMove({
  move,
  byId,
  slotName,
  className = "",
}: {
  move: Move;
  byId: ReadonlyMap<string, Pick<StoredRecord, "artist" | "title">>;
  slotName: (id: string) => string;
  className?: string;
}) {
  const { t } = useI18n();
  const r = byId.get(move.recordId);
  return <p className={className}>{moveLine(move, r ? artistAndTitle(r) : t("app.recordFallback"), slotName, t)}</p>;
}
