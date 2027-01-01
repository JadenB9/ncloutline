"use client";

import { getRealtime } from "@/lib/supabase/client";

// what teammates change, as it happens. one channel for the whole room, and
// the components pick out the tables they care about. it used to be a channel
// per card and per panel, and a busy room ran into the limit of 100.
//
// nothing is filtered by column here: row level security already keeps a
// member to their own room, and supabase can't match such a filter on a
// delete, which carries only the id of the row that went away. with filters,
// a question someone deleted stayed on everybody else's screen.

// the columns to send along, all of them when there's no list
const TABLES = {
  sections: undefined,
  // everything but ydoc_state: that is the whole notes document, and it used
  // to go to everyone in the room each time somebody stopped typing
  questions: [
    "id", "section_id", "difficulty", "flag", "points", "status", "order_index", "updated_at", "claimed_by", "solved_at",
  ],
  answer_submissions: undefined,
  answer_strikes: undefined,
  discussion_messages: undefined,
  activity_events: undefined,
  room_members: undefined,
};

export type LiveTable = keyof typeof TABLES;

export type RowChange =
  | { type: "INSERT" | "UPDATE"; row: Record<string, unknown> & { id: string } }
  | { type: "DELETE"; id: string };

const listeners = new Map<LiveTable, Set<(change: RowChange) => void>>();
const backListeners = new Set<() => void>();

export function onRows(table: LiveTable, fn: (change: RowChange) => void) {
  const set = listeners.get(table) ?? new Set();
  listeners.set(table, set);
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

// the connection was gone for a while (a locked phone, a tunnel, a sleeping
// laptop). nothing that happened in between is sent again, so load it anew.
export function onBack(fn: () => void) {
  backListeners.add(fn);
  return () => {
    backListeners.delete(fn);
  };
}

export function connectRoom(roomId: string) {
  const realtime = getRealtime();
  const channel = realtime.channel(`room:${roomId}:${Math.random().toString(36).slice(2)}`);
  for (const table of Object.keys(TABLES) as LiveTable[]) {
    const select = TABLES[table];
    channel.on("postgres_changes", { event: "*", schema: "public", table, ...(select ? { select } : {}) }, (payload) => {
      const change: RowChange =
        payload.eventType === "DELETE"
          ? { type: "DELETE", id: (payload.old as { id: string }).id }
          : { type: payload.eventType, row: payload.new as { id: string } };
      listeners.get(table)?.forEach((fn) => fn(change));
    });
  }
  let joined = false;
  channel.subscribe((status) => {
    if (status !== "SUBSCRIBED") return;
    if (joined) backListeners.forEach((fn) => fn());
    joined = true;
  });
  return () => {
    realtime.removeChannel(channel);
  };
}
