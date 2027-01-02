import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { connectRoom, onBack, onDoc, onLink, onRows, sendDoc, type RowChange } from "@/lib/live";

// the browser's side of the room's socket, with the browser and the server
// played by a few lines. what really goes over the wire is tested in the j4den
// repo (workers/multiplayer/test/ncl.test.mjs) and in tests/e2e.

class FakeSocket {
  static all: FakeSocket[] = [];
  static get last() {
    return FakeSocket.all[FakeSocket.all.length - 1]!;
  }
  sent: string[] = [];
  onopen = () => {};
  onclose = () => {};
  onmessage = (_: { data: string }) => {};
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {}
  say(message: unknown) {
    this.onmessage({ data: typeof message === "string" ? message : JSON.stringify(message) });
  }
}

// timers that go off when the test says so
type Job = { fn: () => void; at: number; every?: number };
let jobs = new Map<number, Job>();
let now = 0;
let ids = 0;
function pass(ms: number) {
  for (const end = now + ms; ; ) {
    const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) {
      now = end;
      return;
    }
    const [id, job] = next;
    now = job.at;
    if (job.every) job.at += job.every;
    else jobs.delete(id);
    job.fn();
  }
}

const g = globalThis as unknown as Record<string, unknown>;
const real = Object.fromEntries(["WebSocket", "window", "document", "setTimeout", "clearTimeout", "setInterval", "clearInterval"].map((k) => [k, g[k]]));
const page = new EventTarget();
let leave = () => {};
let offs: Array<() => void> = [];

describe("live feed of a room", () => {
  beforeAll(() => {
    const clear = (id: number) => void jobs.delete(id);
    Object.assign(g, {
      WebSocket: FakeSocket,
      window: Object.assign(new EventTarget(), { location: { href: "https://j4den.com/NCLtest/room/ABC234" } }),
      document: Object.assign(page, { hidden: false }),
      setTimeout: (fn: () => void, ms: number) => (jobs.set(++ids, { fn, at: now + ms }), ids),
      setInterval: (fn: () => void, ms: number) => (jobs.set(++ids, { fn, at: now + ms, every: ms }), ids),
      clearTimeout: clear,
      clearInterval: clear,
    });
  });
  afterAll(() => {
    Object.assign(g, real);
  });
  beforeEach(() => {
    jobs = new Map();
    FakeSocket.all = [];
    leave = connectRoom();
  });
  afterEach(() => {
    leave();
    offs.forEach((off) => off());
    offs = [];
  });

  test("hands each table's changes to who asked for them", () => {
    const seen: RowChange[] = [];
    offs = [onRows("sections", (c) => seen.push(c))];
    FakeSocket.last.onopen();
    FakeSocket.last.say({ table: "sections", type: "INSERT", row: { id: "a" } });
    FakeSocket.last.say({ table: "questions", type: "INSERT", row: { id: "q" } });
    FakeSocket.last.say({ table: "sections", type: "DELETE", id: "a" });
    expect(seen.map((c) => [c.type, c.type === "DELETE" ? c.id : c.row.id])).toEqual([["INSERT", "a"], ["DELETE", "a"]]);
    expect(FakeSocket.last.url).toBe("wss://j4den.com/api/live");
  });

  test("passes on what's typed, for the right question, and only while connected", () => {
    const seen: string[][] = [];
    offs = [onDoc("q1", (event, data) => seen.push([event, data]))];
    sendDoc("q1", "message", "AA==");
    FakeSocket.last.onopen();
    sendDoc("q1", "message", "AQ==");
    expect(FakeSocket.last.sent).toEqual([JSON.stringify({ doc: "q1", event: "message", data: "AQ==" })]);
    FakeSocket.last.say({ doc: "q1", event: "awareness", data: "Ag==" });
    FakeSocket.last.say({ doc: "q2", event: "message", data: "Aw==" });
    expect(seen).toEqual([["awareness", "Ag=="]]);
  });

  test("comes back after a break and says so", () => {
    let backs = 0;
    const link: boolean[] = [];
    offs = [onBack(() => (backs += 1)), onLink((up) => link.push(up))];
    FakeSocket.last.onopen();
    expect(backs).toBe(0);
    FakeSocket.last.onclose();
    for (let i = 0; i < 4; i++) {
      pass(25_000);
      FakeSocket.last.onclose(); // still no network
    }
    expect(FakeSocket.all).toHaveLength(5);
    pass(25_000);
    FakeSocket.last.onopen();
    expect(backs).toBe(1);
    expect(link).toEqual([true, false, true]);
  });

  test("notices a connection that died without a word", () => {
    FakeSocket.last.onopen();
    for (let i = 0; i < 10; i++) {
      pass(25_000);
      expect(FakeSocket.last.sent).toHaveLength(i + 1);
      FakeSocket.last.say("pong");
    }
    expect(FakeSocket.all).toHaveLength(1);
    pass(34_000); // the next ping stays without an answer
    expect(FakeSocket.all).toHaveLength(2);
  });

  test("doesn't wait when the page is looked at again", () => {
    FakeSocket.last.onopen();
    page.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.last.sent).toEqual(["ping"]);
    FakeSocket.last.say("pong");
    FakeSocket.last.onclose();
    page.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.all).toHaveLength(2);
    pass(20_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  test("is over when the room is left", () => {
    FakeSocket.last.onopen();
    leave();
    pass(100_000);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.all).toHaveLength(1);
    expect(jobs.size).toBe(0);
  });
});
