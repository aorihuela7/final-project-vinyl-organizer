/**
 * The purchase simulator, off the page's thread: replaying 100 purchases on a
 * big collection takes seconds on a phone, and the page keeps answering taps
 * meanwhile. Started by the simulator card (see simulate-client.ts).
 */
import { simulatePurchases } from "@/lib/layout/simulate";
import type { SimulationAnswer, SimulationRequest } from "./simulate-client";

const scope = self as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<SimulationRequest>) => void): void;
  postMessage(answer: SimulationAnswer): void;
};

scope.addEventListener("message", (event) => {
  const { id, input } = event.data;
  try {
    scope.postMessage({ id, result: simulatePurchases(input.records, input.shelves, input.settings, input.options) });
  } catch {
    scope.postMessage({ id, failed: true });
  }
});
