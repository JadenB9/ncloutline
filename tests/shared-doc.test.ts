import { afterEach, describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { SharedDoc } from "@/lib/shared-doc";

// loading and saving the notes of one question, with the api route played by a
// function. the live half needs two browsers, see tests/e2e/run.mjs.

const realFetch = globalThis.fetch;
const docs: SharedDoc[] = [];
let saves = 0;

type Answer = { status: number; body?: unknown };

function open(id: string, get: () => Answer, put: () => Answer = () => ({ status: 200, body: { ok: true } })) {
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const isPut = init?.method === "PUT";
    if (isPut) saves += 1;
    const { status, body } = isPut ? put() : get();
    return new Response(JSON.stringify(body ?? null), { status });
  }) as unknown as typeof fetch;
  const d = new SharedDoc(id);
  d.retain();
  docs.push(d);
  return d;
}

function stored(text: string) {
  const doc = new Y.Doc();
  doc.getText("t").insert(0, text);
  return Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
}

const empty = () => ({ status: 200, body: { state: null } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const type = (d: SharedDoc, text: string) => d.doc.getText("t").insert(0, text);

afterEach(() => {
  globalThis.fetch = realFetch;
  saves = 0;
});

describe("the shared notes", () => {
  test("show what's stored", async () => {
    const d = open("a", () => ({ status: 200, body: { state: stored("from before") } }));
    expect(d.getStatus().loaded).toBeNull();
    await wait(20);
    expect(d.getStatus().loaded).toBe(true);
    expect(d.doc.getText("t").toString()).toBe("from before");
  });

  test("don't pass a failed load off as empty notes", async () => {
    let status = 503;
    const d = open("b", () => (status === 200 ? empty() : { status }));
    await wait(20);
    expect(d.getStatus().loaded).toBe(false);
    status = 200;
    await d.load();
    expect(d.getStatus().loaded).toBe(true);
  });

  test("say so while they can't be saved, and keep trying", async () => {
    let status = 503;
    const d = open("c", empty, () => ({ status }));
    type(d, "x");
    await wait(1700);
    expect(d.getStatus().problem).toMatch(/Trying again/);
    status = 200;
    await wait(3200);
    expect(d.getStatus().problem).toBeNull();
    expect(saves).toBe(2);
  });

  test("stop trying when asking again can't help", async () => {
    for (const [status, words] of [[401, /session has expired/], [413, /too long/]] as const) {
      saves = 0;
      const d = open(`d${status}`, empty, () => ({ status }));
      type(d, "x");
      await wait(1700);
      expect(d.getStatus().problem).toMatch(words);
      await wait(200);
      expect(saves).toBe(1);
    }
  });

  test("go out at once when somebody leaves the room", async () => {
    const d = open("leave", empty);
    await wait(20);
    type(d, "last words");
    await d.finish();
    expect(saves).toBe(1);
    await d.finish();
    expect(saves).toBe(1);
  });

  test("save one burst of typing once", async () => {
    const d = open("e", empty);
    for (const c of "hello") type(d, c);
    await wait(1700);
    expect(saves).toBe(1);
  });
});
