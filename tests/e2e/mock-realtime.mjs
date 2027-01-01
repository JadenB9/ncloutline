// the realtime half of the mock: enough of Supabase Realtime's websocket for
// several browsers in one room. phoenix frames (protocol 2.0.0), broadcasts
// passed on to everyone else on the topic, and postgres_changes sent out the
// way the real server does it:
//   - an insert or update only reaches a channel whose token may read the row
//     (the room_id claim, like the select policies in 0002_rls.sql)
//   - a delete carries nothing but the primary key and skips those policies,
//     and a filter on any other column therefore never matches one
//   - the token is whatever the channel sent last, so a client that swaps the
//     member's token for the public key goes quiet here too

import { createHmac } from "node:crypto";
import { accept } from "./mini-ws.mjs";

const KIND_PUSH = 3; // client -> server
const KIND_BROADCAST = 4; // server -> client

export function createRealtime({ server, secret, roomOf }) {
  const sockets = new Set(); // { ws, topics: Map(topic -> { joinRef, claims, bindings }) }
  const stats = { broadcasts: 0, broadcastBytes: 0, changes: 0, changeBytes: 0 };
  let down = false;
  let delay = 0;
  let nextId = 1;

  // the public key isn't signed with our secret: it gets in, but has no room
  function claimsOf(token) {
    const [h, p, s] = String(token ?? "").split(".");
    if (!h || !p || !s) return {};
    const good = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
    if (good !== s) return {};
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    return claims.exp * 1000 > Date.now() ? claims : {};
  }

  function send(ws, frame) {
    if (delay) setTimeout(() => ws.send(JSON.stringify(frame)), delay);
    else ws.send(JSON.stringify(frame));
  }

  function onText(sock, text) {
    const [joinRef, ref, topic, event, payload] = JSON.parse(text);
    const ok = (response = {}) => send(sock.ws, [joinRef, ref, topic, "phx_reply", { status: "ok", response }]);
    if (event === "heartbeat") return ok();
    if (event === "phx_join") {
      const bindings = (payload.config?.postgres_changes ?? []).map((b) => ({ ...b, id: nextId++ }));
      sock.topics.set(topic, { joinRef, claims: claimsOf(payload.access_token), bindings });
      ok({ postgres_changes: bindings });
      if (bindings.length) {
        send(sock.ws, [null, null, topic, "system", {
          channel: topic.replace(/^realtime:/, ""), extension: "postgres_changes", message: "Subscribed to PostgreSQL", status: "ok",
        }]);
      }
      return;
    }
    if (event === "phx_leave") {
      sock.topics.delete(topic);
      return ok();
    }
    if (event === "access_token") {
      const ch = sock.topics.get(topic);
      if (ch) ch.claims = claimsOf(payload.access_token);
    }
  }

  // [kind, lengths of join_ref, ref, topic, event, metadata, encoding] then those
  // strings, then the payload; on the way back out the two refs are gone
  function onBinary(sock, buf) {
    if (buf[0] !== KIND_PUSH) return;
    const [, joinLen, refLen, topicLen, eventLen, metaLen, encoding] = buf;
    let at = 7 + joinLen + refLen;
    const topic = buf.subarray(at, (at += topicLen));
    const event = buf.subarray(at, (at += eventLen));
    const body = buf.subarray(at + metaLen);
    const name = topic.toString("utf8");
    if (!sock.topics.has(name)) return;
    stats.broadcasts += 1;
    stats.broadcastBytes += body.length;
    const out = Buffer.concat([Buffer.from([KIND_BROADCAST, topicLen, eventLen, 0, encoding]), topic, event, body]);
    for (const other of sockets) {
      if (other !== sock && other.topics.has(name)) other.ws.send(out);
    }
  }

  server.on("upgrade", (req, socket, head) => {
    if (down || !req.url.startsWith("/realtime/v1/websocket")) return socket.destroy();
    const sock = { ws: accept(req, socket, head), topics: new Map() };
    sockets.add(sock);
    sock.ws.on("message", (data, isBinary) => (isBinary ? onBinary(sock, data) : onText(sock, data.toString())));
    sock.ws.on("close", () => sockets.delete(sock));
  });

  function change(type, table, row, old) {
    const record = type === "DELETE" ? null : row;
    const oldRecord = type === "INSERT" ? null : { id: (old ?? row).id };
    const seen = record ?? oldRecord;
    for (const sock of sockets) {
      for (const [topic, ch] of sock.topics) {
        const hits = ch.bindings
          .filter((b) => b.table === table && (b.event === "*" || b.event === type))
          .filter((b) => {
            if (!b.filter) return true;
            const [, col, value] = /^([a-z_]+)=eq\.(.*)$/.exec(b.filter) ?? [];
            return col in seen && String(seen[col]) === value;
          });
        if (!hits.length) continue;
        const ids = hits.map((b) => b.id);
        // `select` on a binding picks the columns
        const picked = hits[0].select && record
          ? Object.fromEntries(Object.entries(record).filter(([k]) => k === "id" || hits[0].select.includes(k)))
          : record;
        if (type !== "DELETE" && (!ch.claims.room_id || roomOf(table, row) !== ch.claims.room_id)) continue;
        stats.changes += 1;
        stats.changeBytes += JSON.stringify(picked ?? seen).length;
        send(sock.ws, [null, null, topic, "postgres_changes", {
          ids,
          data: {
            schema: "public", table, type, commit_timestamp: new Date().toISOString(), errors: null,
            columns: Object.keys(picked ?? seen).map((name) => ({ name, type: "text" })),
            ...(picked ? { record: picked } : {}),
            ...(oldRecord ? { old_record: oldRecord } : {}),
          },
        }]);
      }
    }
  }

  return {
    change,
    stats,
    // cut everyone off and refuse new connections, or let them back in
    setDown(v) {
      down = v;
      if (v) for (const s of sockets) s.ws.terminate();
    },
    // the real server is a round trip away
    setDelay(ms) {
      delay = ms;
    },
    topics: () => [...sockets].map((s) => [...s.topics.keys()]),
    close: () => {
      for (const s of sockets) s.ws.terminate();
    },
  };
}
