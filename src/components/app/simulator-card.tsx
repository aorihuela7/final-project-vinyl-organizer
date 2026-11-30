"use client";

import { useState } from "react";
import { simulatePurchases, type SimulationResult } from "@/lib/layout/simulate";
import { toLayoutRecord, toShelfSpecs, toSortSettings, type ShelfConfig, type StoredRecord } from "@/lib/shelf/model";
import { simulatorDetails, simulatorVerdict, type SimulatorScenario } from "@/lib/shelf/simulator-summary";
import { renderMsg } from "@/i18n/core";
import { useI18n } from "@/i18n/client";
import { btnPrimary, card, select } from "../ui";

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

  const run = () => {
    setRunning(true);
    // Let the button show "Running…" before the (synchronous) simulation.
    setTimeout(() => {
      const data = simulatePurchases(records.map(toLayoutRecord), toShelfSpecs(config.furniture), toSortSettings(config.settings), {
        purchases: PURCHASES,
        seed: 2026,
        slackPct: config.settings.slackPct,
        fill: scenario === "now" ? undefined : scenario / 100,
      });
      setResult({ scenario, data });
      setRunning(false);
    }, 30);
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
        {/* As tall as the select next to it, like Import next to its field. */}
        <button type="button" onClick={run} disabled={running || records.length === 0} className={btnPrimary}>
          {running ? t("simulator.running") : t("simulator.run", { count: PURCHASES })}
        </button>
      </div>
      {result && (
        <div className="grid gap-2" aria-live="polite">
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
          <p className="text-sm text-ink">{renderMsg(t, simulatorVerdict(result.data, result.scenario))}</p>
          <p className="text-xs text-muted">{renderMsg(t, simulatorDetails(result.data))}</p>
        </div>
      )}
    </section>
  );
}
