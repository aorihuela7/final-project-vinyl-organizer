/**
 * What the purchase simulator found, in words: how many fewer (or more)
 * records the app's method moved than pushing records forward, or that both
 * ways came out the same. The methods are named by what they do, never by the
 * project's versions.
 */
import { msg, type Msg } from "@/i18n/core";
import type { SimulationResult } from "@/lib/layout/simulate";

/** The shelves as they are ("now"), or filled to this % once every purchase is in. */
export type SimulatorScenario = "now" | number;

export function simulatorVerdict(result: Pick<SimulationResult, "purchases" | "naive" | "minimum">, scenario: SimulatorScenario): Msg {
  const label = scenario === "now" ? msg("simulator.scenarioNow") : msg("simulator.scenarioFull", { pct: scenario });
  const fewer = result.naive.recordsMoved - result.minimum.recordsMoved;
  // "over 100 purchases": its own count, since the sentence's plural follows the records.
  const purchases = msg("simulator.purchases", { count: result.purchases });
  if (fewer > 0) return msg("simulator.fewer", { scenario: label, purchases, count: fewer });
  if (fewer < 0) return msg("simulator.more", { scenario: label, purchases, count: -fewer });
  // Here the purchases are the subject: the plural follows them ("1 purchase goes", "100 purchases go").
  if (result.naive.recordsMoved === 0) return msg("simulator.none", { scenario: label, count: result.purchases });
  return msg("simulator.same", { scenario: label, count: result.purchases });
}

/** The smaller numbers under the verdict: purchases that went straight in, and the most moves one purchase took. */
export function simulatorDetails(result: Pick<SimulationResult, "naive" | "minimum">): Msg {
  return msg("simulator.details", {
    naiveDirect: result.naive.direct,
    minimumDirect: result.minimum.direct,
    naiveWorst: result.naive.worst,
    minimumWorst: result.minimum.worst,
  });
}
