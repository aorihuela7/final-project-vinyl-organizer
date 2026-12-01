/**
 * Unsaved edits in Shelves & order, kept for this tab (sessionStorage) as
 * well as in memory. Leaving the app with the browser's back button, or by
 * the brand link, is a client-side navigation that beforeunload can't catch:
 * the app's state is gone once other pages were visited, and a full load (a
 * reload, a bookmark) starts it over. One draft per owner: the signed-in
 * account ("remote:<user id>"), or "local" for the browser demo.
 *
 * A draft carries the base it was started from (the account, the collection,
 * and its saved shelves). It's given back only while that base still
 * matches, the same check that drops a stale draft in memory. Without storage
 * (private mode, full) the draft simply lives in memory, as before.
 */
import type { FurnitureConfig, ShelfConfig } from "@/lib/shelf/model";

const PREFIX = "ro:setup-draft:";

/** The same shape as Shelves & order's draft: the edited shelves and settings, and the shelves removed with Undo still offered. */
export type StoredSetupDraft = { base: string; config: ShelfConfig; removed: Array<{ shelf: FurnitureConfig; at: number }> };

function store(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";

function isShelf(v: unknown): v is FurnitureConfig {
  return isObject(v) && typeof v.key === "string" && typeof v.name === "string" && typeof v.rows === "number" && typeof v.cols === "number" && Array.isArray(v.compartments);
}

/** Whether a parsed value looks like a draft this app wrote (anything else is dropped, never shown). */
function isDraft(v: unknown): v is StoredSetupDraft {
  if (!isObject(v) || typeof v.base !== "string" || !isObject(v.config) || !Array.isArray(v.removed)) return false;
  const { furniture, settings } = v.config;
  if (!Array.isArray(furniture) || !furniture.every(isShelf) || !isObject(settings)) return false;
  if (!Array.isArray(settings.sortLevels) || typeof settings.slackPct !== "number" || typeof settings.ignoreArticles !== "boolean") return false;
  return v.removed.every((r) => isObject(r) && typeof r.at === "number" && isShelf(r.shelf));
}

export function saveSetupDraft(owner: string, draft: StoredSetupDraft) {
  try {
    store()?.setItem(PREFIX + owner, JSON.stringify(draft));
  } catch {
    // Storage full or unavailable: the draft lives in memory only.
  }
}

/**
 * The owner's draft, if it was made for this base (the same account,
 * collection, and saved shelves). Only reads: a stale or unreadable draft is
 * removed by whoever keeps the drafts in step (clearSetupDraft).
 */
export function loadSetupDraft(owner: string, base: string): StoredSetupDraft | null {
  try {
    const raw = store()?.getItem(PREFIX + owner);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isDraft(value) && value.base === base ? value : null;
  } catch {
    return null;
  }
}

export function clearSetupDraft(owner: string) {
  try {
    store()?.removeItem(PREFIX + owner);
  } catch {
    // Nothing to remove.
  }
}
