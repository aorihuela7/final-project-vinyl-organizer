"use client";

import type { JobRow } from "@/lib/store/remote";
import { APP_NAME } from "@/lib/config";
import { useI18n } from "@/i18n/client";
import { btnPrimarySm, card } from "../ui";

/**
 * An import's progress, by pages: Discogs' item count includes formats the
 * app ignores, so the first count people see is the one on their shelves.
 * Starting from scratch shows only its message and the bar: behind the scenes
 * it's an import, but nothing on screen says so. A dropped connection is
 * tried again ("retrying"); when every try fails ("lost"), the import is saved
 * and goes on with "Try again" or once the browser is back online.
 */
export function ImportProgress({
  job,
  message,
  scratch = false,
  retrying = false,
  lost = false,
  onRetry,
}: {
  job: JobRow | null;
  message: string;
  scratch?: boolean;
  retrying?: boolean;
  lost?: boolean;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const total = job?.items_total ?? null;
  const done = job?.items_done ?? 0;
  const pct = total ? Math.round((done / total) * 100) : null;
  const pages = job?.total_pages ?? null;
  return (
    <div className={`${card} mx-auto flex w-full max-w-md flex-col gap-3 p-5`} role="status" aria-live="polite">
      <h1 className="font-display text-lg text-ink">{job?.source === "demo" ? t("importing.demoTitle") : message}</h1>
      <div className="h-3 overflow-hidden rounded-pill bg-meter-track shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)]">
        <div className="h-full transition-[width]" style={{ width: `${scratch ? (job?.status === "done" ? 100 : 60) : (pct ?? 5)}%`, background: "var(--gradient-meter)" }} />
      </div>
      {lost ? (
        <div className="flex flex-col items-start gap-2" role="alert">
          <p className="text-sm text-ink">{t("importing.lost", { app: APP_NAME })}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className={btnPrimarySm}>
              {t("common.tryAgain")}
            </button>
          )}
        </div>
      ) : retrying ? (
        <p className="text-sm text-muted">{t("importing.retrying")}</p>
      ) : (
        !scratch && (
          <>
            <p className="text-sm text-muted">{pages ? t("importing.page", { page: Math.min(job!.next_page, pages), pages }) : t("importing.talking")}</p>
            <p className="text-xs text-muted">{t("importing.closeTab")}</p>
          </>
        )
      )}
    </div>
  );
}
