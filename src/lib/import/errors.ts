import type { ApiErrorCode } from "@/lib/error-codes";
import { ImportError } from "./service";

/**
 * What an API route may tell the browser about a failure: a code, never a
 * sentence (the browser translates it). Expected errors (4xx) keep their own
 * code; database and server details are logged, and the browser gets `fallback`.
 */
export function publicError(err: unknown, fallback: ApiErrorCode, where: string): { status: number; code: ApiErrorCode } {
  if (err instanceof ImportError && err.status < 500) return { status: err.status, code: err.code };
  console.error(`[${where}]`, err);
  return { status: err instanceof ImportError ? err.status : 500, code: fallback };
}
