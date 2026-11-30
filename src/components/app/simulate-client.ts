/**
 * Running the purchase simulator without freezing the page: in a worker
 * (simulate.worker.ts), so taps keep answering while a phone works through a
 * big collection, and on the page itself when a worker can't start or fails,
 * after the button has had a moment to say "Running…".
 */
import { simulatePurchases, type SimulationOptions, type SimulationResult } from "@/lib/layout/simulate";
import type { LayoutRecord, ShelfSpec, SortSettings } from "@/lib/layout";

export type SimulationInput = { records: LayoutRecord[]; shelves: ShelfSpec[]; settings: SortSettings; options: SimulationOptions };
export type SimulationRequest = { id: number; input: SimulationInput };
export type SimulationAnswer = { id: number; result: SimulationResult } | { id: number; failed: true };

/** What the simulator needs of a worker: a Worker, or a stand-in in tests. */
export type SimulationWorker = Pick<Worker, "postMessage" | "terminate" | "addEventListener" | "removeEventListener">;

export type Simulator = {
  run: (input: SimulationInput) => Promise<SimulationResult>;
  /**
   * Stops the worker (the card is gone, or Next hid the page, which keeps the card's state): a run still waiting for
   * its answer fails instead of waiting forever, so the card's button comes back.
   */
  dispose: () => void;
};

/** How long the page waits before running the simulation itself, so "Running…" is painted first. */
const PAINT_MS = 30;

/** `start` creates the worker, the first time the simulation runs. */
export function createSimulator(start: () => SimulationWorker): Simulator {
  let worker: SimulationWorker | null = null;
  let broken = false;
  let disposed = false;
  let lastId = 0;
  /** How each run waiting for the worker's answer fails, if the worker is stopped first: a stopped worker never answers. */
  const waiting = new Set<(err: Error) => void>();

  const onPage = (input: SimulationInput) =>
    new Promise<SimulationResult>((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(simulatePurchases(input.records, input.shelves, input.settings, input.options));
        } catch (err) {
          reject(err);
        }
      }, PAINT_MS),
    );

  const inWorker = (input: SimulationInput, w: SimulationWorker) =>
    new Promise<SimulationResult>((resolve, reject) => {
      const id = ++lastId;
      const stop = () => {
        waiting.delete(fail);
        w.removeEventListener("message", onMessage);
        w.removeEventListener("error", onError);
        w.removeEventListener("messageerror", onError);
      };
      const fail = (err: Error) => {
        stop();
        reject(err);
      };
      const onMessage = (event: Event) => {
        const answer = (event as MessageEvent<SimulationAnswer>).data;
        if (answer?.id !== id) return;
        stop();
        if ("result" in answer) resolve(answer.result);
        else reject(new Error("The simulation failed in the worker."));
      };
      // The worker's script didn't load (or was refused), or an answer couldn't be read.
      const onError = () => fail(new Error("The worker failed."));
      waiting.add(fail);
      w.addEventListener("message", onMessage);
      w.addEventListener("error", onError);
      w.addEventListener("messageerror", onError);
      w.postMessage({ id, input } satisfies SimulationRequest);
    });

  return {
    async run(input) {
      if (!worker && !broken) {
        try {
          worker = start();
        } catch {
          broken = true;
        }
      }
      if (worker) {
        try {
          return await inWorker(input, worker);
        } catch (err) {
          // Stopped while it ran: nothing is wrong with the worker, and nothing is left to answer.
          if (disposed) throw err;
          // From now on, on the page.
          broken = true;
          worker?.terminate();
          worker = null;
        }
      }
      return onPage(input);
    },
    dispose() {
      disposed = true;
      for (const fail of [...waiting]) fail(new Error("The simulator was stopped."));
      worker?.terminate();
      worker = null;
    },
  };
}
