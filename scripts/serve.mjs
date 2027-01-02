// the built app on localhost, the way j4den.com serves it: the files from out/,
// every /room/<code> answered with the room page, and the rooms themselves from
// the worker in the j4den repo.
//
//   npx wrangler dev --port 8788       in workers/multiplayer of j4den
//   bun run build && bun run start     http://localhost:3000/NCLtest
//
// PORT and ROOMS_URL change the two addresses. the browser test uses this file
// too, and can cut the connection or play a server that doesn't answer.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../out");
const BASE = "/NCLtest";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

function fileFor(pathname) {
  const inside = pathname.slice(BASE.length);
  if (inside === "") return "index.html";
  if (/^\/room\/[^/]+$/.test(inside)) return "room.html";
  const file = path.join(OUT, inside);
  return file.startsWith(OUT) && existsSync(file) && statSync(file).isFile() ? inside : null;
}

// only the scripts next wrote into the page itself may run, like on the site
function policy(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`
  );
  return (
    `default-src 'self'; script-src 'self' ${[...new Set(hashes)].join(" ")}; style-src 'self' 'unsafe-inline'; ` +
    "img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
  );
}

export function serve({ port, rooms }) {
  const target = new URL(rooms);
  const sockets = new Set();
  let down = false; // the live connection is cut
  let asleep = false; // the rooms don't answer at all

  const isApi = (url) => url.startsWith(`${BASE}/api/`);
  const upstream = (req) => ({
    host: target.hostname, port: target.port, method: req.method, path: "/ncl" + req.url.slice(`${BASE}/api`.length), headers: req.headers,
  });

  const server = http.createServer((req, res) => {
    if (isApi(req.url)) {
      const gone = () => {
        res.writeHead(502, { "content-type": "text/plain", "cache-control": "no-store" });
        res.end("Bad gateway");
      };
      if (asleep) return gone();
      const ask = http.request(upstream(req), (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      });
      ask.on("error", gone);
      return req.pipe(ask);
    }
    const { pathname } = new URL(req.url, "http://localhost");
    const file = pathname === BASE || pathname.startsWith(BASE + "/") ? fileFor(pathname) : null;
    const body = readFileSync(path.join(OUT, file ?? "404.html"));
    const type = TYPES[path.extname(file ?? "404.html")] ?? "application/octet-stream";
    const headers = { "content-type": type, "x-content-type-options": "nosniff" };
    if (type.startsWith("text/html")) headers["content-security-policy"] = policy(body.toString());
    res.writeHead(file ? 200 : 404, headers);
    res.end(body);
  });

  server.on("upgrade", (req, socket, head) => {
    if (!isApi(req.url) || down || asleep) return socket.destroy();
    const { path: to } = upstream(req);
    const there = net.connect(Number(target.port), target.hostname, () => {
      const lines = [`GET ${to} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      there.write(lines.join("\r\n") + "\r\n\r\n");
      if (head.length) there.write(head);
      socket.pipe(there).pipe(socket);
    });
    sockets.add(socket);
    const end = () => {
      sockets.delete(socket);
      socket.destroy();
      there.destroy();
    };
    for (const s of [socket, there]) s.on("error", end).on("close", end);
  });

  return new Promise((ready) => {
    server.listen(port, () =>
      ready({
        setDown(on) {
          down = on;
          if (on) for (const s of sockets) s.destroy();
        },
        setAsleep(on) {
          asleep = on;
        },
        close() {
          for (const s of sockets) s.destroy();
          server.closeAllConnections();
          server.close();
        },
      })
    );
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(path.join(OUT, "index.html"))) {
    console.error("Nothing to serve yet. Run: bun run build");
    process.exit(1);
  }
  const port = Number(process.env.PORT || 3000);
  await serve({ port, rooms: process.env.ROOMS_URL || "http://127.0.0.1:8788" });
  console.log(`http://localhost:${port}${BASE}`);
}
