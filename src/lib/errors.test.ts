import { afterEach, describe, expect, it, vi } from "vitest";
import { msg, renderMsg, translator } from "@/i18n/core";
import { ApiError, apiError, discogsErrorCode, errorReason, importFailure, isOffline, isTransient, replacementFailure, retryDelay } from "./errors";
import { APP_NAME } from "./config";

const en = translator("en").t;
const es = translator("es").t;
const pt = translator("pt").t;
const fallback = msg("notices.addFailed");

describe("API errors", () => {
  it("read the code and the wait from the body, or the wait from Retry-After", async () => {
    const body = await apiError(Response.json({ code: "too_many", retryAfterMs: 4200 }, { status: 429 }));
    expect([body.status, body.code, body.retryAfterMs]).toEqual([429, "too_many", 4200]);
    const header = await apiError(new Response("busy", { status: 429, headers: { "Retry-After": "7" } }));
    expect([header.code, header.retryAfterMs]).toEqual([null, 7000]);
    const bare = await apiError(new Response(null, { status: 500 }));
    expect([bare.code, bare.retryAfterMs]).toEqual([null, null]);
  });

  it("keep the server's text out of what people see", async () => {
    const err = await apiError(Response.json({ error: "An account can have at most 25000 rows in records" }, { status: 400 }));
    expect(renderMsg(en, errorReason(err, fallback))).toBe("Couldn't add the record.");
    expect(err.message).not.toContain("25000");
  });
});

describe("telling a dropped connection apart", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("recognizes fetch's network errors in every browser, and supabase-js passing them on", () => {
    for (const text of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed", "The network connection was lost.", "TypeError: Failed to fetch"]) {
      expect(isOffline(new TypeError(text))).toBe(true);
    }
    expect(isOffline({ message: "TypeError: Failed to fetch" })).toBe(true);
  });

  it("doesn't take a bug or a server answer for a dropped connection", () => {
    expect(isOffline(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(isOffline(new ApiError(502, "discogs_down", null))).toBe(false);
    expect(isOffline(new Error("duplicate key value violates unique constraint"))).toBe(false);
  });

  it("trusts the browser when it says it's offline", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(isOffline(new Error("anything"))).toBe(true);
  });

  it("retries dropped connections and server hiccups, not refusals", () => {
    expect(isTransient(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransient(new ApiError(500, "server", null))).toBe(true);
    expect(isTransient(new ApiError(503, "discogs_busy", null))).toBe(true);
    expect(isTransient(new ApiError(404, "not_found", null))).toBe(false);
    expect(isTransient(new ApiError(401, "signed_out", null))).toBe(false);
    expect(isTransient(new Error("It took too long."))).toBe(false);
  });
});

describe("what people are told", () => {
  it("says there's no connection instead of “TypeError: Failed to fetch”", () => {
    expect(renderMsg(en, errorReason(new TypeError("Failed to fetch"), fallback))).toBe("No connection. Check your internet and try again.");
    expect(renderMsg(es, errorReason(new TypeError("Failed to fetch"), fallback, msg("errors.offlineSave")))).toBe("No hay conexión, así que no se guardó nada. Vuelve a intentarlo.");
  });

  it("names what went wrong from the route's code, in the current language", () => {
    expect(renderMsg(en, errorReason(new ApiError(429, "too_many", 3000), fallback))).toBe("Too many requests in a row. Wait a moment and try again.");
    expect(renderMsg(es, errorReason(new ApiError(404, "release_not_found", null), fallback))).toBe("Esa edición ya no está en Discogs.");
    expect(renderMsg(en, errorReason(new ApiError(503, "discogs_busy", null), fallback))).toBe("Discogs is busy right now. Try again in a minute.");
    expect(renderMsg(en, errorReason(new ApiError(502, null, null), fallback))).toBe("Discogs didn't answer. Try again later.");
    expect(renderMsg(pt, errorReason(new ApiError(409, "collection_changed", null), fallback))).toBe(
      "Sua coleção mudou em outra aba ou em outro dispositivo. Recarregue a página para vê-la.",
    );
  });

  it("falls back to the caller's message for anything else", () => {
    expect(errorReason(new Error("relation \"records\" does not exist"), fallback)).toEqual(fallback);
    expect(errorReason(new ApiError(500, "server", null), fallback)).toEqual(fallback);
    expect(errorReason("weird", fallback)).toEqual(fallback);
  });
});

describe("import errors", () => {
  it("store a code for each Discogs answer", () => {
    expect(discogsErrorCode(404)).toBe("user_not_found");
    expect(discogsErrorCode(403)).toBe("private");
    expect(discogsErrorCode(401)).toBe("private");
    expect(discogsErrorCode(429)).toBe("discogs_busy");
    expect(discogsErrorCode(502)).toBe("discogs_down");
    expect(discogsErrorCode(422)).toBe("discogs_error");
  });

  it("are explained with the username, in the current language", () => {
    expect(renderMsg(en, importFailure("user_not_found", "no-such-user")!)).toBe("We couldn't find the Discogs user “no-such-user”. Check the spelling.");
    expect(renderMsg(es, importFailure("private", "ana")!)).toBe("La colección de “ana” no es pública. Hazla pública en la configuración de privacidad de Discogs y vuelve a intentarlo.");
    expect(renderMsg(translator("pt").t, importFailure("user_not_found", "ana")!)).toBe("Não encontramos o usuário do Discogs “ana”. Confira se está escrito certo.");
  });

  it("name the app from its single constant, so renaming it renames the quota message too", () => {
    expect(importFailure("too_big", "bob")).toEqual({ key: "errors.tooBig", vars: { app: APP_NAME } });
    expect(renderMsg(pt, importFailure("too_big", "bob")!)).toBe(`Esta coleção é grande demais para o ${APP_NAME}: uma conta pode ter até 25.000 discos.`);
  });

  it("say when another import took over, instead of blaming the username or Discogs", () => {
    expect(renderMsg(en, importFailure("replaced", "bob")!)).toBe("Another import started in another tab or on another device, so this one stopped.");
    expect(renderMsg(es, importFailure("replaced", "bob")!)).toBe("Empezó otra importación en otra pestaña o en otro dispositivo, así que esta se detuvo.");
    expect(renderMsg(pt, importFailure("replaced", "bob")!)).toBe("Outra importação começou em outra aba ou em outro dispositivo, então esta parou.");
  });

  it("name the user once when replacing a collection fails", () => {
    expect(renderMsg(en, replacementFailure("no-such-user", importFailure("user_not_found", "no-such-user")!))).toBe(
      "We couldn't find the Discogs user “no-such-user”. Check the spelling. Your current collection didn't change.",
    );
    expect(renderMsg(es, replacementFailure("ana", importFailure("private", "ana")!))).toBe(
      "La colección de “ana” no es pública. Hazla pública en la configuración de privacidad de Discogs y vuelve a intentarlo. Tu colección actual no cambió.",
    );
    // A reason that doesn't say who keeps the name in front of it.
    expect(renderMsg(en, replacementFailure("wooda", importFailure("discogs_down", "wooda")!))).toBe(
      "Couldn't import “wooda”: Discogs didn't answer. Try again later. Your current collection didn't change.",
    );
    expect(renderMsg(pt, replacementFailure("wooda", msg("errors.offline")))).toBe(
      "Não foi possível importar “wooda”: Sem conexão. Confira sua internet e tente de novo. Sua coleção atual não mudou.",
    );
  });

  it("leave older free-text errors and unknown codes to the generic message", () => {
    expect(importFailure("We couldn't find the Discogs user \"x\". Check the spelling.", "x")).toBeNull();
    expect(importFailure("discogs_error", "x")).toBeNull();
    expect(importFailure(null, "x")).toBeNull();
  });
});

describe("waiting before a retry", () => {
  it("follows the server's hint within limits", () => {
    expect(retryDelay(new ApiError(429, "too_many", 4200), 3000)).toBe(4200);
    expect(retryDelay(new ApiError(429, "too_many", 120_000), 3000)).toBe(30_000);
    expect(retryDelay(new ApiError(429, "too_many", 10), 3000)).toBe(1000);
    expect(retryDelay(new TypeError("Failed to fetch"), 3000)).toBe(3000);
  });
});
