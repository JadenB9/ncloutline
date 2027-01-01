// just enough of bun's test module for tsc. the full @types/bun package also
// retypes fetch and friends for the whole app, which the supabase client
// setup in lib/supabase/server.ts then fails against.
declare module "bun:test" {
  type Fn = () => void | Promise<void>;

  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: Fn, timeout?: number): void;
  export function beforeAll(fn: Fn): void;
  export function afterAll(fn: Fn): void;
  export function beforeEach(fn: Fn): void;
  export function afterEach(fn: Fn): void;

  interface Matchers {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toMatchObject(expected: object): void;
    toMatch(expected: string | RegExp): void;
    toContain(expected: unknown): void;
    toHaveLength(expected: number): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeGreaterThan(expected: number): void;
    toBeGreaterThanOrEqual(expected: number): void;
    not: Matchers;
  }

  export function expect(actual: unknown, message?: string): Matchers;

  export const mock: {
    module(name: string, factory: () => unknown): void;
  };
}

// the parts of the mock supabase the unit tests use
declare module "*/mock-supabase.mjs" {
  type Row = Record<string, unknown>;
  export function createMock(opts?: { secret?: string }): {
    tables: Record<string, Row[]>;
    realtime: {
      change(type: "INSERT" | "UPDATE" | "DELETE", table: string, row: Row): void;
      setDown(down: boolean): void;
      topics(): string[][];
    };
    listen(port: number): Promise<void>;
    close(): Promise<void>;
  };
}
