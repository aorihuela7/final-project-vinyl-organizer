/**
 * An in-memory stand-in for the Supabase client, enough for the import
 * service in Vitest: tables as arrays of rows, and the query builder calls it
 * makes (select with an exact count, insert, upsert on a conflict target,
 * update, delete; eq, neq, in, lt, lte, gt, gte, is, not, or; order, limit,
 * range; maybeSingle, single, or awaiting the query). One user, no RLS. Rows
 * get an id and their created_at (and a record its synced_at) like the
 * database's defaults. Only for tests: the app never imports it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

let nextId = 1;

/** Compares two column values: timestamps by time, everything else as is. */
function compare(a: unknown, b: unknown): number {
  if (typeof a === "string" && typeof b === "string") {
    const [x, y] = [Date.parse(a), Date.parse(b)];
    if (Number.isFinite(x) && Number.isFinite(y) && /\d{4}-\d{2}-\d{2}T/.test(a) && /\d{4}-\d{2}-\d{2}T/.test(b)) return x - y;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : -1;
  if (b === null || b === undefined) return 1;
  return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0;
}

/** One condition of PostgREST's filter syntax, as `or()` gets them: "column.op.value". */
function condition(expr: string): Filter {
  const [column, op, ...rest] = expr.split(".");
  const value = rest.join(".");
  if (op === "is" && value === "null") return (r) => r[column!] === null || r[column!] === undefined;
  if (op === "eq") return (r) => String(r[column!]) === value;
  if (op === "neq") return (r) => String(r[column!]) !== value;
  throw new Error(`The fake Supabase doesn't know "${expr}".`);
}

type Result = { data: unknown; error: null | { message: string; code?: string }; count?: number | null };

class Query {
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private filters: Filter[] = [];
  private sorts: Array<{ column: string; ascending: boolean }> = [];
  private max: number | null = null;
  private from = 0;
  private payload: unknown = null;
  private conflict: string[] = [];
  private returning = false;
  private counting = false;
  private head = false;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select(_columns?: string, options?: { count?: "exact"; head?: boolean }) {
    if (this.op === "select") {
      this.counting = options?.count === "exact";
      this.head = !!options?.head;
    } else this.returning = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = "insert";
    this.payload = rows;
    return this;
  }
  upsert(rows: Row | Row[], options?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = rows;
    this.conflict = (options?.onConflict ?? "id").split(",").map((c) => c.trim());
    return this;
  }
  update(patch: Row) {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((r) => r[column] === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((r) => r[column] !== value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((r) => values.includes(r[column]));
    return this;
  }
  lt(column: string, value: unknown) {
    this.filters.push((r) => r[column] !== null && r[column] !== undefined && compare(r[column], value) < 0);
    return this;
  }
  lte(column: string, value: unknown) {
    this.filters.push((r) => r[column] !== null && r[column] !== undefined && compare(r[column], value) <= 0);
    return this;
  }
  gt(column: string, value: unknown) {
    this.filters.push((r) => r[column] !== null && r[column] !== undefined && compare(r[column], value) > 0);
    return this;
  }
  gte(column: string, value: unknown) {
    this.filters.push((r) => r[column] !== null && r[column] !== undefined && compare(r[column], value) >= 0);
    return this;
  }
  is(column: string, value: null) {
    this.filters.push((r) => (r[column] ?? null) === value);
    return this;
  }
  not(column: string, op: string, value: unknown) {
    if (op !== "is" || value !== null) throw new Error(`The fake Supabase doesn't know not(${op}).`);
    this.filters.push((r) => r[column] !== null && r[column] !== undefined);
    return this;
  }
  or(expr: string) {
    const any = expr.split(",").map(condition);
    this.filters.push((r) => any.some((f) => f(r)));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: options?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  range(from: number, to: number) {
    this.from = from;
    this.max = to - from + 1;
    return this;
  }
  async maybeSingle() {
    const result = this.run();
    if (result.error) return result;
    const rows = result.data as Row[];
    return { data: rows[0] ?? null, error: null };
  }
  async single() {
    const result = this.run();
    if (result.error) return result;
    const rows = result.data as Row[];
    return rows.length === 1 ? { data: rows[0]!, error: null } : { data: null, error: { message: `Expected one row, got ${rows.length}.` } };
  }
  then<A, B>(resolve?: ((value: Result) => A | PromiseLike<A>) | null, reject?: ((reason: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve()
      .then(() => this.run())
      .then(resolve, reject);
  }

  private matching(): Row[] {
    const rows = (this.db.tables[this.table] ??= []);
    let out = rows.filter((r) => this.filters.every((f) => f(r)));
    for (const s of [...this.sorts].reverse()) out = [...out].sort((a, b) => compare(a[s.column], b[s.column]) * (s.ascending ? 1 : -1));
    return out;
  }

  private run(): Result {
    const failure = this.db.fail?.(this.table, this.op, this.payload);
    if (failure) return { data: null, error: failure };
    const rows = (this.db.tables[this.table] ??= []);
    if (this.op === "select") {
      const all = this.matching();
      const page = all.slice(this.from, this.max === null ? undefined : this.from + this.max);
      return { data: this.head ? null : page.map((r) => ({ ...r })), error: null, count: this.counting ? all.length : null };
    }
    if (this.op === "insert" || this.op === "upsert") {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
      const written: Row[] = [];
      for (const input of list) {
        const existing = this.op === "upsert" ? rows.find((r) => this.conflict.every((c) => r[c] === input[c] && input[c] !== null && input[c] !== undefined)) : undefined;
        if (existing) {
          Object.assign(existing, input);
          written.push(existing);
          continue;
        }
        const now = new Date().toISOString();
        const row: Row = { id: `row-${nextId++}`, created_at: now, ...(this.table === "records" ? { synced_at: now } : {}), ...input };
        rows.push(row);
        written.push(row);
      }
      return { data: this.returning ? written.map((r) => ({ ...r })) : null, error: null };
    }
    const hit = this.matching();
    if (this.op === "update") {
      for (const r of hit) Object.assign(r, this.payload as Row);
      return { data: this.returning ? hit.map((r) => ({ ...r })) : null, error: null };
    }
    this.db.tables[this.table] = rows.filter((r) => !hit.includes(r));
    return { data: this.returning ? hit.map((r) => ({ ...r })) : null, error: null };
  }
}

export type FakeDb = {
  tables: Record<string, Row[]>;
  /** Makes a write fail like the database would (a check violation, say): return the error, or nothing. */
  fail?: (table: string, op: string, payload: unknown) => { message: string; code?: string } | undefined;
};

/** A client over `tables`, which the test can read and change between calls. */
export function fakeSupabase(tables: Record<string, Row[]>): { client: SupabaseClient; db: FakeDb } {
  const db: FakeDb = { tables };
  const client = { from: (table: string) => new Query(db, table) } as unknown as SupabaseClient;
  return { client, db };
}
