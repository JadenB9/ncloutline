"use client";

import * as Y from "yjs";
import {
  Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates,
} from "y-protocols/awareness";
import { getRealtime } from "@/lib/supabase/client";
import { apiPath } from "@/lib/api-path";
import { csrfFetch } from "@/lib/auth/csrf-client";

// the prompt and the notes of one question: a Y.Doc that is loaded and saved
// through /api/questions/[id]/doc, while live edits and cursors go straight to
// the teammates' browsers over a supabase broadcast channel. those messages
// are fire and forget, so whoever missed some catches up from the saved copy.

const SAVE_AFTER_MS = 1500;
const SAVE_AT_LEAST_MS = 10_000; // for someone who types without a break
const CATCH_UP_AFTER_MS = 30_000;
const MISSED_ONE_MS = 3_000;
const CLOSE_AFTER_MS = 20_000;
const RETRY_MS = [3_000, 10_000, 30_000];
// the broadcast is json with one number per byte, and supabase drops messages
// over 256 KB. a bigger edit is saved first and the others are told to load it.
const MAX_BROADCAST_BYTES = 50_000;
// browsers refuse a request that outlives its page when the body is over 64 KB
const MAX_KEEPALIVE_CHARS = 60_000;

export type DocStatus = {
  // null until the first answer, so an empty editor can tell "nothing written
  // yet" from "couldn't load what's there"
  loaded: boolean | null;
  // why the last edits aren't saved, in words for the person who typed them
  problem: string | null;
};

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(b64: string) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

// channels on their way out. asking for the same one again too soon would
// hand back the one that is closing.
const leaving = new Map<string, Promise<unknown>>();

export class SharedDoc {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  private channel: ReturnType<ReturnType<typeof getRealtime>["channel"]> | null = null;
  private joined = false;
  private status: DocStatus = { loaded: null, problem: null };
  private listeners = new Set<() => void>();
  private users = 0;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private catchUpTimer: ReturnType<typeof setTimeout> | null = null;
  private missedTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false; // edited here since the last save went out
  private dirtySince = 0;
  private saving = false;
  private failures = 0;
  private tellOthers = false; // an edit was too big to broadcast
  private savedVector: Uint8Array | null = null;
  private gone = false; // the question was deleted
  private closed = false;

  constructor(readonly id: string) {
    this.doc.on("update", this.onDocUpdate);
    this.awareness.on("update", this.onAwarenessUpdate);
    this.load();
    this.join();
  }

  // ---- for useSyncExternalStore ----

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getStatus = () => this.status;

  private setStatus(patch: Partial<DocStatus>) {
    const next = { ...this.status, ...patch };
    if (next.loaded === this.status.loaded && next.problem === this.status.problem) return;
    this.status = next;
    this.listeners.forEach((fn) => fn());
  }

  // ---- live edits ----

  private join() {
    if (this.closed) return;
    const last = leaving.get(this.id);
    if (last) {
      last.finally(() => this.join());
      return;
    }
    this.channel = getRealtime()
      .channel(`q:${this.id}`)
      .on("broadcast", { event: "message" }, ({ payload }) => this.apply(payload))
      .on("broadcast", { event: "reload" }, () => this.load())
      .on("broadcast", { event: "awareness" }, ({ payload }) => {
        try {
          applyAwarenessUpdate(this.awareness, Uint8Array.from(payload as number[]), this);
        } catch {
          // not an awareness update
        }
      });
    let before = false;
    this.channel.subscribe((status) => {
      this.joined = status === "SUBSCRIBED";
      if (!this.joined) {
        const others = [...this.awareness.getStates().keys()].filter((c) => c !== this.doc.clientID);
        removeAwarenessStates(this.awareness, others, this);
        return;
      }
      this.sendCursor();
      // back after a break: fetch what the others did and send what we did
      if (before) {
        this.load();
        this.catchUp();
      }
      before = true;
    });
  }

  private broadcast(event: string, payload: number[]) {
    if (this.joined) this.channel?.send({ type: "broadcast", event, payload }).catch(() => {});
  }

  private apply(payload: unknown) {
    try {
      Y.applyUpdate(this.doc, Uint8Array.from(payload as number[]), this);
    } catch {
      // not a yjs update
    }
    // built on an edit that never got here: by now it's in the saved copy
    if (this.doc.store.pendingStructs || this.doc.store.pendingDs) {
      this.missedTimer ??= setTimeout(() => {
        this.missedTimer = null;
        this.load();
      }, MISSED_ONE_MS);
    }
  }

  private onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    if (update.length <= MAX_BROADCAST_BYTES) this.broadcast("message", Array.from(update));
    else this.tellOthers = true;
    if (!this.dirty) this.dirtySince = Date.now();
    this.dirty = true;
    this.scheduleSave(Math.max(0, Math.min(SAVE_AFTER_MS, this.dirtySince + SAVE_AT_LEAST_MS - Date.now())));
    this.scheduleCatchUp();
  };

  // only ever our own cursor. passing on everybody else's as well made every
  // move echo once per teammate.
  private onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
    if ([...added, ...updated, ...removed].includes(this.doc.clientID)) this.sendCursor();
  };

  private sendCursor() {
    if (!this.awareness.meta.has(this.doc.clientID)) return;
    this.broadcast("awareness", Array.from(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])));
  }

  // once things have settled, one full copy in case a message got lost
  private scheduleCatchUp() {
    this.catchUpTimer ??= setTimeout(() => {
      this.catchUpTimer = null;
      this.catchUp();
    }, CATCH_UP_AFTER_MS);
  }

  private catchUp() {
    const all = Y.encodeStateAsUpdate(this.doc);
    if (all.length <= MAX_BROADCAST_BYTES) this.broadcast("message", Array.from(all));
    else if (this.dirty || this.saving) this.tellOthers = true;
    else this.broadcast("reload", []);
  }

  // ---- load and save ----

  load = async () => {
    const res = await fetch(apiPath(`/api/questions/${this.id}/doc`)).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { state: string | null } | null) : null;
    if (!data) {
      // what's on screen stays, this only matters before the first load
      if (!this.status.loaded) this.setStatus({ loaded: false });
      return;
    }
    if (data.state) {
      try {
        Y.applyUpdate(this.doc, fromBase64(data.state), this);
      } catch {
        // stored bytes from before the api route checked them
      }
    }
    this.setStatus({ loaded: true });
  };

  private scheduleSave(ms: number) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), ms);
  }

  private async save() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.dirty || this.saving || this.gone) return;
    this.saving = true;
    this.dirty = false;
    const vector = Y.encodeStateVector(this.doc);
    const res = await this.put(Y.encodeStateAsUpdate(this.doc)).catch(() => null);
    this.saving = false;

    if (res?.ok) {
      this.failures = 0;
      this.savedVector = vector;
      this.setStatus({ problem: null });
      if (this.tellOthers) {
        this.tellOthers = false;
        this.broadcast("reload", []);
      }
      if (this.dirty) this.scheduleSave(SAVE_AFTER_MS);
      return;
    }

    if (res?.status === 404) {
      this.gone = true;
      return;
    }
    this.dirty = true;
    this.setStatus({ problem: this.explain(res?.status) });
    // a full document or an expired session doesn't get better by asking again,
    // but the next edit still tries
    if (res && res.status >= 400 && res.status < 500 && res.status !== 429) return;
    this.scheduleSave(RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]!);
  }

  private explain(status?: number) {
    if (status === 413) return "Not saved: these notes are too long. Shorten them or use a second question.";
    if (status === 401) return "Not saved: your session has expired. Copy what you need, then leave and rejoin the room.";
    if (status && status >= 400 && status < 500 && status !== 429) return "Not saved. Copy what you need and reload the page.";
    return "Not saved yet. Trying again.";
  }

  private put(update: Uint8Array, keepalive = false) {
    return csrfFetch(`/api/questions/${this.id}/doc`, {
      method: "PUT",
      body: JSON.stringify({ state: toBase64(update) }),
      keepalive,
    });
  }

  // the page is going away: send what isn't saved yet, without waiting
  flush() {
    if (this.gone || !(this.dirty || this.saving)) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    let update = Y.encodeStateAsUpdate(this.doc);
    // the server merges, so only the new part will do when the whole is too big
    if (update.length * 1.4 > MAX_KEEPALIVE_CHARS && this.savedVector) {
      update = Y.encodeStateAsUpdate(this.doc, this.savedVector);
    }
    this.put(update, update.length * 1.4 <= MAX_KEEPALIVE_CHARS).catch(() => {});
    // if the page turns out to stay, the ordinary save still runs
    this.dirty = true;
    this.scheduleSave(SAVE_AFTER_MS);
  }

  // someone is leaving the room, which ends the session: what isn't saved yet
  // has to be in before that
  async finish() {
    if (this.gone || !(this.dirty || this.saving)) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const res = await this.put(Y.encodeStateAsUpdate(this.doc)).catch(() => null);
    if (res?.ok) this.dirty = false;
  }

  // ---- who's using it ----

  // called on every look-up, so one nobody ends up showing closes too
  touch() {
    if (this.users > 0) return;
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => this.close(), CLOSE_AFTER_MS);
  }

  retain() {
    this.users += 1;
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  // a section someone left closes its documents after a moment, which gives
  // the channel back. one with unsaved edits stays until they are in.
  release() {
    this.users -= 1;
    if (this.users > 0) return;
    this.awareness.setLocalStateField("cursor", null);
    this.touch();
  }

  private async close() {
    await this.save();
    if (this.users > 0) return;
    if ((this.dirty || this.saving) && !this.gone) return this.touch();
    this.closed = true;
    docs.delete(this.id);
    for (const t of [this.saveTimer, this.catchUpTimer, this.missedTimer, this.closeTimer]) if (t) clearTimeout(t);
    removeAwarenessStates(this.awareness, [this.doc.clientID], "closed");
    if (this.channel) {
      const done = getRealtime()
        .removeChannel(this.channel)
        .catch(() => {})
        .finally(() => leaving.delete(this.id));
      leaving.set(this.id, done);
    }
    this.awareness.destroy();
    this.doc.destroy();
  }

  // our cursor leaves with the page, and comes back if the page does
  private parked: Record<string, unknown> | null = null;
  park() {
    this.parked = this.awareness.getLocalState();
    removeAwarenessStates(this.awareness, [this.doc.clientID], "window unload");
  }
  unpark() {
    if (this.parked) this.awareness.setLocalState(this.parked);
    this.parked = null;
    this.load();
  }
}

// both editors of a card, and the same card opened again, share one document
const docs = new Map<string, SharedDoc>();

export function getSharedDoc(questionId: string) {
  let d = docs.get(questionId);
  if (!d) {
    d = new SharedDoc(questionId);
    docs.set(questionId, d);
  }
  d.touch();
  return d;
}

// waits for the last edits, but not for ever
export function saveOpenDocs(atMostMs = 4000) {
  return Promise.race([
    Promise.all([...docs.values()].map((d) => d.finish())),
    new Promise((done) => setTimeout(done, atMostMs)),
  ]);
}

if (typeof window !== "undefined") {
  // don't lose the last second of typing. phones often kill a page in the
  // background without a pagehide, so going out of sight counts too.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") docs.forEach((d) => d.flush());
  });
  window.addEventListener("pagehide", () => {
    docs.forEach((d) => {
      d.flush();
      d.park();
    });
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) docs.forEach((d) => d.unpark());
  });
}
