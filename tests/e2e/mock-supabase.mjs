// an in-memory stand-in for the slice of Supabase the app talks to: PostgREST
// reads and writes on our tables, the check_rate_limit rpc, the
// question_answer_groups view, and the realtime socket (mock-realtime.mjs).
//
//   node tests/e2e/mock-supabase.mjs            # listens on 54329
//   MOCK_PORT=5555 node tests/e2e/mock-supabase.mjs

import http from "node:http";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createRealtime } from "./mock-realtime.mjs";

const now = () => new Date().toISOString();

const DEFAULTS = {
  rooms: () => ({ id: randomUUID(), token_hash: null, created_at: now() }),
  room_members: () => ({ id: randomUUID(), last_section_id: null, joined_at: now(), last_seen_at: now() }),
  sections: () => ({ id: randomUUID(), category_key: null, is_custom: false, created_at: now() }),
  questions: () => ({
    id: randomUUID(), prompt: "", notes: "", flag: "", points: 0, status: "not_started",
    ydoc_state: null, claimed_by: null, claimed_at: null, solved_at: null, updated_at: now(),
  }),
  answer_submissions: () => ({ id: randomUUID(), value: "", confidence: 50, status: "proposed", created_at: now(), updated_at: now() }),
  answer_strikes: () => ({ id: randomUUID(), created_at: now() }),
  discussion_messages: () => ({ id: randomUUID(), created_at: now() }),
  activity_events: () => ({
    id: randomUUID(), actor_fingerprint: null, actor_display_name: null, actor_color: null,
    target_type: null, target_id: null, payload: null, created_at: now(),
  }),
  rate_limit_events: () => ({ id: randomUUID(), created_at: now() }),
};

// which column points at which table, for `sections!inner(room_id)` style
// embeds and `sections.room_id=eq.x` filters
const PARENTS = {
  questions: { sections: ["section_id", "sections"] },
  answer_submissions: { questions: ["question_id", "questions"] },
};

export function createMock({ secret = "e2e-secret-long-enough-for-hs256" } = {}) {
  const tables = Object.fromEntries(Object.keys(DEFAULTS).map((t) => [t, []]));
  let asleep = false;

  function reset() {
    for (const t of Object.keys(tables)) tables[t] = [];
  }

  // generated / touched columns
  function finish(table, row) {
    if (table === "answer_submissions") row.value_normalized = String(row.value ?? "").trim().toLowerCase();
    if (table === "questions") row.updated_at = now();
    return row;
  }

  function parent(table, row, rel) {
    const link = PARENTS[table]?.[rel];
    if (!link) return null;
    const [col, target] = link;
    return tables[target].find((r) => r.id === row[col]) ?? null;
  }

  function field(table, row, key) {
    if (!key.includes(".")) return row[key];
    const [rel, col] = key.split(".");
    return parent(table, row, rel)?.[col];
  }

  function matches(table, row, filters) {
    return filters.every(([key, op, raw]) => {
      const v = field(table, row, key);
      const sv = v === null || v === undefined ? null : String(v);
      switch (op) {
        case "eq": return sv === raw;
        case "neq": return sv !== raw;
        case "is": return raw === "null" ? v === null || v === undefined : String(v) === raw;
        case "in": {
          const list = raw.replace(/^\(|\)$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
          return list.includes(sv);
        }
        case "gte": return sv !== null && sv >= raw;
        case "gt": return sv !== null && sv > raw;
        case "lte": return sv !== null && sv <= raw;
        case "lt": return sv !== null && sv < raw;
        default: throw new Error(`mock-supabase: unsupported filter ${op}`);
      }
    });
  }

  const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

  function parseFilters(params) {
    const out = [];
    for (const [key, value] of params) {
      if (RESERVED.has(key)) continue;
      const dot = value.indexOf(".");
      out.push([key, value.slice(0, dot), value.slice(dot + 1)]);
    }
    return out;
  }

  // "id, name, sections!inner(room_id)" -> columns + embeds
  function parseSelect(select) {
    const cols = [];
    const embeds = [];
    const src = (select ?? "*").replace(/\s+/g, "");
    const re = /([a-z_]+)(!inner)?\(([^)]*)\)|([a-z_*]+)/g;
    let m;
    while ((m = re.exec(src))) {
      if (m[1]) embeds.push({ rel: m[1], inner: Boolean(m[2]), cols: m[3].split(",").filter(Boolean) });
      else cols.push(m[4]);
    }
    return { cols, embeds };
  }

  function project(table, rows, select) {
    const { cols, embeds } = parseSelect(select);
    const out = [];
    for (const row of rows) {
      const r = cols.includes("*") || cols.length === 0
        ? { ...row }
        : Object.fromEntries(cols.map((c) => [c, row[c]]));
      let keep = true;
      for (const e of embeds) {
        const p = parent(table, row, e.rel);
        if (!p && e.inner) { keep = false; break; }
        r[e.rel] = p ? Object.fromEntries(e.cols.map((c) => [c, p[c]])) : null;
      }
      if (keep) out.push(r);
    }
    return out;
  }

  function sortRows(rows, order) {
    if (!order) return rows;
    const keys = order.split(",").map((o) => {
      const [col, dir] = o.split(".");
      return [col, dir === "desc" ? -1 : 1];
    });
    return rows.slice().sort((a, b) => {
      for (const [col, dir] of keys) {
        const x = a[col], y = b[col];
        if (x === y) continue;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (x < y ? -1 : 1) * dir;
      }
      return 0;
    });
  }

  // the question_answer_groups view: the team confidence formula from the
  // readme, grouped by normalized value
  function answerGroups(questionId) {
    const subs = tables.answer_submissions.filter((s) => s.question_id === questionId && s.status !== "dismissed");
    const total = subs.length;
    const byValue = new Map();
    for (const s of subs) {
      const list = byValue.get(s.value_normalized) ?? [];
      list.push(s);
      byValue.set(s.value_normalized, list);
    }
    return Array.from(byValue, ([value_normalized, list]) => {
      const agreers = list.length;
      const avg = list.reduce((a, s) => a + s.confidence, 0) / agreers;
      const team = Math.max(0, Math.min(100, avg * (agreers / total) + (agreers - 1) * 8));
      return {
        question_id: questionId,
        value_normalized,
        display_value: list[0].value,
        agreer_count: agreers,
        avg_confidence: avg,
        team_confidence: team,
        submissions: list.map((s) => ({
          fingerprint: s.user_fingerprint, name: s.display_name, color: s.color,
          confidence: s.confidence, submission_id: s.id,
        })),
      };
    });
  }

  function checkRateLimit({ p_bucket, p_max, p_window_seconds }) {
    const since = Date.now() - p_window_seconds * 1000;
    tables.rate_limit_events.push({ ...DEFAULTS.rate_limit_events(), bucket: p_bucket });
    const recent = tables.rate_limit_events.filter((e) => e.bucket === p_bucket && Date.parse(e.created_at) >= since);
    return recent.length <= p_max;
  }

  async function readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const text = Buffer.concat(chunks).toString("utf8");
    return text ? JSON.parse(text) : null;
  }

  function send(res, status, body, extraHeaders = {}) {
    const headers = { "content-type": "application/json", ...extraHeaders };
    res.writeHead(status, headers);
    res.end(body === undefined ? "" : JSON.stringify(body));
  }

  // PostgREST answers with one object when asked for one, and complains
  // when the count isn't exactly one
  function reply(res, req, rows, status = 200, extra = {}) {
    const accept = req.headers.accept ?? "";
    if (accept.includes("vnd.pgrst.object+json")) {
      if (rows.length !== 1) {
        return send(res, 406, {
          code: "PGRST116", details: `${rows.length} rows`, hint: null,
          message: "JSON object requested, multiple (or no) rows returned",
        });
      }
      return send(res, status, rows[0], extra);
    }
    return send(res, status, rows, extra);
  }

  // the room a row belongs to, for the select policies
  function roomOf(table, row) {
    if (table === "rooms") return row.id;
    if (table === "questions") return tables.sections.find((s) => s.id === row.section_id)?.room_id;
    if (table === "answer_strikes") return tables.answer_submissions.find((s) => s.id === row.submission_id)?.room_id;
    return row.room_id;
  }

  // what hangs off a row goes with it, and each of those is a delete event too
  const CASCADES = {
    sections: [["questions", "section_id"]],
    questions: [["answer_submissions", "question_id"], ["discussion_messages", "question_id"]],
    answer_submissions: [["answer_strikes", "submission_id"]],
  };
  function drop(table, rows) {
    const gone = new Set(rows);
    tables[table] = tables[table].filter((r) => !gone.has(r));
    for (const row of rows) realtime.change("DELETE", table, row);
    const ids = new Set(rows.map((r) => r.id));
    for (const [child, col] of CASCADES[table] ?? []) {
      drop(child, tables[child].filter((r) => ids.has(r[col])));
    }
    if (table === "room_members") {
      for (const q of tables.questions.filter((x) => ids.has(x.claimed_by))) {
        q.claimed_by = null;
        realtime.change("UPDATE", "questions", q);
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      // what the gateway of a paused project answers
      if (asleep) return send(res, 540, { message: "project paused" });
      const url = new URL(req.url, "http://mock");
      const prefer = req.headers.prefer ?? "";

      if (url.pathname === "/__reset" && req.method === "POST") {
        reset();
        return send(res, 200, { ok: true });
      }
      if (url.pathname === "/__dump") return send(res, 200, tables);

      const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
      if (rpc) {
        const body = (await readBody(req)) ?? {};
        if (rpc[1] === "check_rate_limit") return send(res, 200, checkRateLimit(body));
        if (rpc[1] === "cleanup_rate_limits") return send(res, 200, null);
        return send(res, 404, { message: `unknown rpc ${rpc[1]}` });
      }

      const m = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
      if (!m) return send(res, 404, { message: "not found" });
      const table = m[1];
      const filters = parseFilters(url.searchParams);
      const select = url.searchParams.get("select");

      if (table === "question_answer_groups") {
        const q = filters.find((f) => f[0] === "question_id" && f[1] === "eq");
        return reply(res, req, q ? answerGroups(q[2]) : []);
      }
      if (!tables[table]) return send(res, 404, { message: `unknown table ${table}` });

      if (req.method === "GET" || req.method === "HEAD") {
        let rows = tables[table].filter((r) => matches(table, r, filters));
        rows = sortRows(rows, url.searchParams.get("order"));
        const limit = url.searchParams.get("limit");
        if (limit) rows = rows.slice(0, Number(limit));
        const out = project(table, rows, select);
        const extra = {};
        if (prefer.includes("count=exact")) {
          extra["content-range"] = out.length === 0 ? `*/${out.length}` : `0-${out.length - 1}/${out.length}`;
        }
        if (req.method === "HEAD") {
          res.writeHead(200, { "content-type": "application/json", ...extra });
          return res.end();
        }
        return reply(res, req, out, 200, extra);
      }

      if (req.method === "POST") {
        const body = await readBody(req);
        const incoming = Array.isArray(body) ? body : [body];
        const conflict = url.searchParams.get("on_conflict")?.split(",") ?? null;
        const written = [];
        for (const item of incoming) {
          let row = conflict && prefer.includes("merge-duplicates")
            ? tables[table].find((r) => conflict.every((c) => String(r[c]) === String(item[c])))
            : null;
          if (row) {
            Object.assign(row, item);
            finish(table, row);
            realtime.change("UPDATE", table, row);
          } else {
            row = finish(table, { ...DEFAULTS[table](), ...item });
            tables[table].push(row);
            realtime.change("INSERT", table, row);
          }
          written.push(row);
        }
        if (!prefer.includes("return=representation")) {
          res.writeHead(201, { "content-type": "application/json" });
          return res.end();
        }
        return reply(res, req, project(table, written, select), 201);
      }

      if (req.method === "PATCH") {
        const patch = await readBody(req);
        const rows = tables[table].filter((r) => matches(table, r, filters));
        for (const r of rows) {
          Object.assign(r, patch);
          finish(table, r);
          realtime.change("UPDATE", table, r);
        }
        if (!prefer.includes("return=representation")) {
          res.writeHead(204);
          return res.end();
        }
        return reply(res, req, project(table, rows, select));
      }

      if (req.method === "DELETE") {
        const rows = tables[table].filter((r) => matches(table, r, filters));
        drop(table, rows);
        if (!prefer.includes("return=representation")) {
          res.writeHead(204);
          return res.end();
        }
        return reply(res, req, project(table, rows, select));
      }

      return send(res, 405, { message: "method not allowed" });
    } catch (err) {
      console.error("mock-supabase:", err);
      return send(res, 500, { message: String(err?.message ?? err) });
    }
  });

  const realtime = createRealtime({ server, secret, roomOf });

  return {
    server,
    tables,
    reset,
    realtime,
    setAsleep(v) {
      asleep = v;
    },
    listen: (port) =>
      new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server.address().port))),
    close: () => {
      realtime.close();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MOCK_PORT || 54329);
  createMock().listen(port).then((p) => console.log(`mock supabase on http://127.0.0.1:${p}`));
}
