import { describe, expect, it, vi } from "vitest";
import { simulatePurchases } from "@/lib/layout/simulate";
import { numbered, shelf } from "@/lib/layout/test-helpers";
import { createSimulator, type SimulationAnswer, type SimulationInput, type SimulationRequest } from "./simulate-client";

const input: SimulationInput = {
  records: numbered(60),
  shelves: [shelf({ rows: 2, cols: 4, defaultCapacity: 10 })],
  settings: { levels: ["artist"], ignoreArticles: false },
  options: { purchases: 20, seed: 2026, slackPct: 10, fill: 0.95 },
};
const expected = simulatePurchases(input.records, input.shelves, input.settings, input.options);

/** A stand-in for the worker: answers what `answer` says, after a tick, as a worker would. */
class FakeWorker extends EventTarget {
  posted: SimulationRequest[] = [];
  terminated = false;
  constructor(private answer: (request: SimulationRequest) => SimulationAnswer | "error") {
    super();
  }
  postMessage(request: SimulationRequest) {
    this.posted.push(request);
    // What a worker gets is a copy.
    const answer = this.answer(structuredClone(request));
    queueMicrotask(() => this.dispatchEvent(answer === "error" ? new Event("error") : new MessageEvent("message", { data: answer })));
  }
  terminate() {
    this.terminated = true;
  }
}

/** A worker that runs the simulation, as simulate.worker.ts does. */
const working = () => new FakeWorker(({ id, input: i }) => ({ id, result: simulatePurchases(i.records, i.shelves, i.settings, i.options) }));

describe("the purchase simulator off the page", () => {
  it("answers from the worker, the same as on the page, with one worker for every run", async () => {
    const worker = working();
    const start = vi.fn(() => worker);
    const simulator = createSimulator(start);
    expect(start).not.toHaveBeenCalled();
    expect(await simulator.run(input)).toEqual(expected);
    expect(await simulator.run(input)).toEqual(expected);
    expect(start).toHaveBeenCalledTimes(1);
    expect(worker.posted).toHaveLength(2);
  });

  it("runs on the page when a worker can't start", async () => {
    const start = vi.fn((): FakeWorker => {
      throw new Error("Workers aren't allowed here.");
    });
    const simulator = createSimulator(start);
    expect(await simulator.run(input)).toEqual(expected);
    // It isn't tried again on every run.
    expect(await simulator.run(input)).toEqual(expected);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("runs on the page when the worker fails, and stops it", async () => {
    const worker = new FakeWorker(() => "error");
    const start = vi.fn(() => worker);
    const simulator = createSimulator(start);
    expect(await simulator.run(input)).toEqual(expected);
    expect(worker.terminated).toBe(true);
    expect(await simulator.run(input)).toEqual(expected);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("stops the worker when the card goes away", async () => {
    const worker = working();
    const simulator = createSimulator(() => worker);
    await simulator.run(input);
    simulator.dispose();
    expect(worker.terminated).toBe(true);
  });
});
