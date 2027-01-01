// the server half of a websocket, as much as the realtime mock needs, so the
// end-to-end run doesn't need a package for it.

import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

const TEXT = 1;
const BINARY = 2;
const CLOSE = 8;
const PING = 9;
const PONG = 10;

// answers the handshake and gives back an emitter with "message" (data,
// isBinary) and "close", plus send() and terminate()
export function accept(req, socket, head) {
  const key = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`
  );

  const ws = new EventEmitter();
  ws.open = true;

  function frame(op, body) {
    if (!ws.open) return;
    const n = body.length;
    const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
    head[0] = 0x80 | op;
    head[1] = n < 126 ? n : n < 65536 ? 126 : 127;
    if (head.length === 4) head.writeUInt16BE(n, 2);
    if (head.length === 10) head.writeBigUInt64BE(BigInt(n), 2);
    socket.write(Buffer.concat([head, body]));
  }
  ws.send = (data) => (typeof data === "string" ? frame(TEXT, Buffer.from(data)) : frame(BINARY, data));
  ws.terminate = () => socket.destroy();

  let buf = head;
  let parts = []; // a message can come in pieces
  let kind = 0;
  function read() {
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15;
      let n = buf[1] & 127;
      let at = 2;
      if (n === 126) {
        if (buf.length < 4) return;
        n = buf.readUInt16BE(2);
        at = 4;
      } else if (n === 127) {
        if (buf.length < 10) return;
        n = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      if (buf.length < at + 4 + n) return;
      const mask = buf.subarray(at, at + 4);
      const body = Buffer.from(buf.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
      const last = buf[0] & 0x80;
      buf = buf.subarray(at + 4 + n);

      if (op === CLOSE) {
        frame(CLOSE, body.subarray(0, 2));
        socket.end();
        return;
      }
      if (op === PING) frame(PONG, body);
      if (op > 2) continue;
      if (op) kind = op;
      parts.push(body);
      if (!last) continue;
      const whole = Buffer.concat(parts);
      parts = [];
      ws.emit("message", whole, kind === BINARY);
    }
  }
  socket.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    read();
  });
  socket.on("error", () => socket.destroy());
  socket.on("close", () => {
    ws.open = false;
    ws.emit("close");
  });
  read();
  return ws;
}
