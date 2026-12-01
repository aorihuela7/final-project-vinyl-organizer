"use client";

import { useEffect, useRef, useState } from "react";
import type { SimulationResult } from "@/lib/layout/simulate";
import { toLayoutRecord, toShelfSpecs, toSortSettings, type ShelfConfig, type StoredRecord } from "@/lib/shelf/model";
import { simulatorDetails, simulatorVerdict, type SimulatorScenario } from "@/lib/shelf/simulator-summary";
import { renderMsg } from "@/i18n/core";
import { useI18n } from "@/i18n/client";
import { btnPrimary, card, select } from "../ui";
import { createSimulator, type Simulator } from "./simulate-client";

const PURCHASES = 100;

/**
 * The purchase simulator: replay 100 purchases on this collection and its
 * saved shelves, pushing records forward (the naive insertion) and with the
 * fewest moves (what the app uses), and compare. The card names the methods by
 * what they do, not by the project's versions.
 */
export function SimulatorCard({ records, config }: { records: StoredRecord[]; config: ShelfConfig }) {
  const { t } = useI18n();
  // "now": the shelves and free space as they are; a number: how full the shelves end up after the purchases.
  const [scenario, setScenario] = useState<SimulatorScenario>(98);
  const [result, setResult] = useState<{ scenario: SimulatorScenario; data: SimulationResult } | null>(null);
  const [running, setRunning] = useState(false);
  // Runs that answered: a run with the same answer as the last is still read out (see the results below).
  const [runs, setRuns] = useState(0);
  // In a worker, started the first time it runs and stopped when the card goes away, or when Next hides the page (it
  // keeps this state): a run cut short fails, so the button comes back instead of staying on "Running…".
  const simulator = useRef<Simulator | null>(null);
  useEffect(() => {
    const s = createSimulator(() => new Worker(new URL("./simulate.worker.ts", import.meta.url), { type: "module" }));
    simulator.current = s;
    return () => {
      s.dispose();
      if (simulator.current === s) simulator.current = null;
    };
  }, []);

  const run = () => {
    const s = simulator.current;
    if (!s) return;
    setRunning(true);
    const chosen = scenario;
    s.run({
      records: records.map(toLayoutRecord),
      shelves: toShelfSpecs(config.furniture),
      settings: toSortSettings(config.settings),
      options: { purchases: PURCHASES, seed: 2026, slackPct: config.settings.slackPct, fill: chosen === "now" ? undefined : chosen / 100 },
    })
      .then((data) => {
        setResult({ scenario: chosen, data });
        setRuns((n) => n + 1);
      })
      // Nothing to show when it fails: the button comes back, to try again.
      .catch(() => {})
      .finally(() => setRunning(false));
  };

  return (
    <section className={`${card} flex flex-col gap-3 p-[18px]`} aria-labelledby="simulator-heading">
      <h2 id="simulator-heading" className="font-display text-lg text-ink">
        {t("simulator.title")}
      </h2>
      <p className="text-sm text-muted">
        {t("simulator.text", { count: PURCHASES })} {t("simulator.saved")}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        {/* Never wider than the card: the select's longest option is cut instead (a 320 px phone in Spanish). */}
        <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm text-muted">
          {t("simulator.howFull")}
          <select
            value={String(scenario)}
            onChange={(e) => setScenario(e.target.value === "now" ? "now" : Number(e.target.value))}
            className={select}
          >
            <option value="now">{t("simulator.asIs")}</option>
            {[90, 95, 98, 100].map((v) => (
              <option key={v} value={v}>
                {t("simulator.fullPct", { pct: v })}
              </option>
            ))}
          </select>
        </label>
        {/* As tall as the select next to it, like Import next to its field. While it runs it keeps focus, as a waiting
            button does (ui.tsx waitingButton): aria-disabled, and pressing it does nothing. */}
        <button
          type="button"
          aria-disabled={running || undefined}
          onClick={() => {
            if (!running) run();
          }}
          disabled={records.length === 0}
          className={btnPrimary}
        >
          {running ? t("simulator.running") : t("simulator.run", { count: PURCHASES })}
        </button>
      </div>
      {/* There from the start, so the first answer is read out too (a region put in already holding its text may not
          be), and read out whole; empty, it takes no room. */}
      <div className="grid gap-2 empty:-mt-3" aria-live="polite" aria-atomic="true">
        {result && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <p className="rounded-card bg-meter-track p-3 text-sm text-ink">
                <span className="block text-muted">{t("simulator.naive")}</span>
                <strong className="font-display text-2xl font-normal">{t("simulator.moved", { count: result.data.naive.recordsMoved })}</strong>
              </p>
              <p className="surface-walnut rounded-card p-3 text-sm">
                <span className="block opacity-85">{t("simulator.minimum")}</span>
                <strong className="font-display text-2xl font-normal">{t("simulator.moved", { count: result.data.minimum.recordsMoved })}</strong>
              </p>
            </div>
            {/* New for every run, so a run with the same answer is read out again. */}
            <p key={runs} className="text-sm text-ink">
              {renderMsg(t, simulatorVerdict(result.data, result.scenario))}
            </p>
            <p className="text-xs text-muted">{renderMsg(t, simulatorDetails(result.data))}</p>
          </>
        )}
      </div>
    </section>
  );
}
