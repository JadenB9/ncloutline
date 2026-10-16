import { beforeEach, describe, expect, test } from "bun:test";
import { STOPPED, clearTimer, elapsed, formatElapsed, isRunning, loadTimer, pause, saveTimer, start } from "@/lib/timer";

// the test runner has no window, so stand in for localStorage
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

describe("timer", () => {
  beforeEach(() => store.clear());

  test("start, pause and resume add up", () => {
    let t = start(STOPPED, 1000);
    expect(isRunning(t)).toBe(true);
    expect(elapsed(t, 4000)).toBe(3000);
    t = pause(t, 4000);
    expect(isRunning(t)).toBe(false);
    expect(elapsed(t, 9999)).toBe(3000);
    t = start(t, 10000);
    expect(elapsed(t, 12000)).toBe(5000);
  });

  test("starting a running timer or pausing a paused one is a no-op", () => {
    const running = start(STOPPED, 1000);
    expect(start(running, 5000)).toBe(running);
    expect(pause(STOPPED, 5000)).toBe(STOPPED);
  });

  test("a clock that went backwards never counts negative", () => {
    const t = start(STOPPED, 5000);
    expect(elapsed(t, 1000)).toBe(0);
  });

  test("formatElapsed", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(7_000)).toBe("0:07");
    expect(formatElapsed(247_000)).toBe("4:07");
    expect(formatElapsed(750_000)).toBe("12:30");
    expect(formatElapsed(3_753_000)).toBe("1:02:33");
    expect(formatElapsed(-5)).toBe("0:00");
  });

  test("saves to localStorage and loads back", () => {
    const t = { startedAt: null, accumulated: 61_000 };
    saveTimer("q1", t);
    expect(loadTimer("q1")).toEqual(t);
    expect(loadTimer("other")).toEqual(STOPPED);
  });

  test("a stopped timer leaves no key behind", () => {
    saveTimer("q1", { startedAt: null, accumulated: 5 });
    saveTimer("q1", STOPPED);
    expect(store.has("ncl:timer:q1")).toBe(false);
    saveTimer("q2", { startedAt: 1, accumulated: 0 });
    clearTimer("q2");
    expect(store.size).toBe(0);
  });

  test("garbage in storage reads as stopped", () => {
    store.set("ncl:timer:q1", "not json");
    expect(loadTimer("q1")).toEqual(STOPPED);
    store.set("ncl:timer:q2", JSON.stringify({ startedAt: "soon", accumulated: "lots" }));
    expect(loadTimer("q2")).toEqual(STOPPED);
  });
});
