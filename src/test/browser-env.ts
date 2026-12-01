/**
 * Just enough of a browser for the app's hooks in Vitest's node environment:
 * window and document as event targets, the address, localStorage, the
 * online flag, cookies, the page's visibility, and fetch answered by the test.
 * Only for tests: the app never imports it.
 */
import { vi } from "vitest";

export type Route = (path: string, body: unknown) => Response | undefined | Promise<Response | undefined>;

/** A JSON answer, as the app's API routes give. */
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export function installBrowser(href = "http://localhost:3000/app") {
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  };
  const location = { href };
  const window = Object.assign(new EventTarget(), {
    location,
    history: {
      state: null as unknown,
      replaceState(_state: unknown, _title: string, url: string) {
        location.href = new URL(url, location.href).href;
      },
    },
  });
  const document = Object.assign(new EventTarget(), { cookie: "", visibilityState: "visible" as "visible" | "hidden" });
  const navigator = { onLine: true };
  /** Every request the app made, in order, with its JSON body. */
  const requests: Array<{ path: string; body: unknown }> = [];
  let route: Route = () => undefined;
  const fetch = vi.fn(async (input: string, init?: { body?: string }) => {
    const path = new URL(input, location.href).pathname + new URL(input, location.href).search;
    const body = init?.body ? (JSON.parse(init.body) as unknown) : undefined;
    requests.push({ path, body });
    return (await route(path, body)) ?? json({ code: "not_found" }, 404);
  });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", navigator);
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("fetch", fetch);
  return {
    window,
    document,
    navigator,
    storage,
    requests,
    /** What the API routes answer (anything unanswered is a 404). */
    answer(next: Route) {
      route = next;
    },
    /** The bodies sent to one route. */
    bodies(path: string) {
      return requests.filter((r) => r.path === path).map((r) => r.body);
    },
  };
}
