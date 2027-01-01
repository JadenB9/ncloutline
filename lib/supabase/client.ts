"use client";

import { RealtimeClient } from "@supabase/realtime-js";

// the browser only needs supabase's websocket: every read and write goes
// through our own api routes. so this is the realtime client by itself and not
// all of supabase-js, one per tab.
let client: RealtimeClient | null = null;
let roomToken: string | null = null;

// the member's token (signRealtimeToken). row level security reads the room
// off it, so without it the room never hears about a change. call this before
// anything subscribes, and again when the server hands out a fresh one.
export function setRoomToken(token: string) {
  roomToken = token;
  client?.setAuth(token).catch(() => {});
}

export function getRealtime() {
  if (client) return client;
  const url = new URL("realtime/v1", process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/*$/, "/"));
  url.protocol = url.protocol.replace("http", "ws");
  client = new RealtimeClient(url.href, {
    params: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
    // asked again on every join and every heartbeat. setAuth() alone is not
    // enough: the client goes back to whatever this returns, and inside
    // supabase-js that was the public key, which has no room.
    accessToken: async () => roomToken,
  });
  if (roomToken) client.setAuth(roomToken).catch(() => {});
  return client;
}
