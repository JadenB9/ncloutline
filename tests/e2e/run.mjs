// drives the built app with playwright against the mock supabase: create a
// room, walk the sections, add a question, use the timer, the checklist,
// the flag check, voting, discussion, the dialogs and shortcuts, in both
// themes and at phone width, checking for console errors, failed requests
// and assets that forget the base path on the way. then a teammate joins, and
// each has to see what the other does, also after a lost connection, a
// sleeping database and an expired session. a stranger has to see nothing.
//
// build first (the mock url and the base path are baked in at build time):
//
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 NEXT_PUBLIC_SUPABASE_ANON_KEY=e2e \
//   SUPABASE_SERVICE_ROLE_KEY=e2e SUPABASE_JWT_SECRET=e2e-secret-long-enough-for-hs256 \
//   NEXT_PUBLIC_BASE_PATH=/NCLtest bun run build
//   node tests/e2e/run.mjs
//
// playwright isn't a dependency of this repo; point PLAYWRIGHT_MODULE at an
// install of it (defaults to "playwright" on the resolution path). set
// E2E_CHANNEL to chrome or msedge to use the browser that's installed instead
// of playwright's own. E2E_SHOTS is where the screenshots go.

import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMock } from "./mock-supabase.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = Number(process.env.E2E_PORT || 3001);
const MOCK_PORT = Number(process.env.MOCK_PORT || 54329);
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "/NCLtest";
const ORIGIN = `http://localhost:${PORT}`;
const APP = ORIGIN + BASE_PATH;
const SHOTS = process.env.E2E_SHOTS || path.join(os.tmpdir(), "ncl-arena-e2e");
mkdirSync(SHOTS, { recursive: true });

const ENV = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e",
  SUPABASE_SERVICE_ROLE_KEY: "e2e",
  SUPABASE_JWT_SECRET: process.env.SUPABASE_JWT_SECRET || "e2e-secret-long-enough-for-hs256",
  NEXT_PUBLIC_BASE_PATH: BASE_PATH,
  PORT: String(PORT),
};

// the favicon is the site's, one level up, and isn't here on localhost. the
// other one is prosemirror putting a cursor back between two list items.
const IGNORE = /_rsc=|\/favicon\.ico|TextSelection endpoint/;

let passed = 0;
const failures = [];
async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String(err?.message ?? err).split("\n").slice(0,6).join(" | ")}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function watch(page) {
  const log = { console: [], errors: [], failed: [], bad: [], requests: [] };
  page.on("console", (m) => {
    if ((m.type() === "error" || m.type() === "warning") && !IGNORE.test(m.text()) && !IGNORE.test(m.location().url)) log.console.push(m.text());
  });
  page.on("pageerror", (e) => log.errors.push(String(e)));
  page.on("requestfailed", (r) => {
    if (!IGNORE.test(r.url())) log.failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !IGNORE.test(r.url())) log.bad.push(`${r.status()} ${r.url()}`);
  });
  page.on("request", (r) => log.requests.push(r.url()));
  return log;
}

function clean(log, label) {
  assert(log.errors.length === 0, `${label}: page errors ${JSON.stringify(log.errors)}`);
  assert(log.console.length === 0, `${label}: console ${JSON.stringify(log.console.slice(0, 3))}`);
  assert(log.failed.length === 0, `${label}: failed requests ${JSON.stringify(log.failed.slice(0, 3))}`);
  assert(log.bad.length === 0, `${label}: bad responses ${JSON.stringify(log.bad.slice(0, 3))}`);
}

function basePathOk(log) {
  const own = log.requests.filter((u) => u.startsWith(ORIGIN)).map((u) => new URL(u).pathname);
  const stray = own.filter((p) => p !== BASE_PATH && !p.startsWith(BASE_PATH + "/"));
  assert(stray.length === 0, `requests outside the base path: ${stray.slice(0, 5).join(", ")}`);
}

async function theme(page) {
  return page.evaluate(() => document.documentElement.getAttribute("data-theme") ?? "dark");
}
async function noHorizontalScroll(page) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `horizontal overflow: scrollWidth ${sw} > ${iw}`);
}
async function shot(page, name) {
  await sleep(500); // let the colour transitions after a theme toggle finish
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(APP);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  throw new Error("next start never answered");
}

async function main() {
  const mock = createMock({ secret: ENV.SUPABASE_JWT_SECRET });
  await mock.listen(MOCK_PORT);

  const next = spawn(process.execPath, [path.join(ROOT, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], {
    cwd: ROOT,
    env: ENV,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOut = "";
  next.stdout.on("data", (d) => (serverOut += d));
  next.stderr.on("data", (d) => (serverOut += d));

  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL });
  try {
    await waitForServer();

    // ---- landing, theme contract ----
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
    const page = await context.newPage();
    const log = watch(page);

    await step("landing loads under the base path with no errors", async () => {
      await page.goto(APP, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Practice NCL as a team" }).waitFor();
      assert((await theme(page)) === "dark", "dark should be the default on a dark device");
      clean(log, "landing");
      basePathOk(log);
      const fonts = log.requests.filter((u) => /_next\/static\/media\/.*\.woff2/.test(u));
      assert(fonts.length > 0 && fonts.every((u) => u.startsWith(APP + "/_next/")), "fonts must load under the base path");
      await noHorizontalScroll(page);
      await shot(page, "landing-dark");
    });

    await step("pre-paint theme script sits in <head>", async () => {
      const html = await (await page.request.get(APP)).text();
      const at = html.indexOf("localStorage.getItem('theme')");
      assert(at > 0 && at < html.indexOf("</head>"), "theme script missing from head");
      assert(html.includes('name="theme-color"'), "theme-color meta missing");
    });

    await step("toggle switches to light, saves it, and survives a reload", async () => {
      await page.locator("[data-theme-toggle]").click();
      assert((await theme(page)) === "light", "toggle did not set data-theme=light");
      assert((await page.evaluate(() => localStorage.getItem("theme"))) === "light", "localStorage.theme not saved");
      const metas = await page.evaluate(() => Array.from(document.querySelectorAll('meta[name="theme-color"]'), (m) => m.content));
      assert(metas.length > 0 && metas.every((c) => c.toLowerCase() === "#eef0f4"), `theme-color not updated: ${metas}`);
      await page.reload({ waitUntil: "domcontentloaded" });
      assert((await theme(page)) === "light", "light theme lost on reload");
      await page.waitForLoadState("networkidle");
      clean(log, "landing light");
      await shot(page, "landing-light");
    });

    await step("a light-mode device gets light with nothing saved", async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
      const p = await ctx.newPage();
      await p.goto(APP, { waitUntil: "domcontentloaded" });
      assert((await theme(p)) === "light", "device preference ignored");
      assert((await p.evaluate(() => localStorage.getItem("theme"))) === null, "nothing should be saved yet");
      await ctx.close();
    });

    await step("phone width: landing has no horizontal scroll", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await noHorizontalScroll(page);
      await shot(page, "landing-phone-light");
      await page.locator("[data-theme-toggle]").click();
      assert((await theme(page)) === "dark", "toggle back to dark failed");
      await shot(page, "landing-phone-dark");
      await page.setViewportSize({ width: 1280, height: 800 });
    });

    await step("joining a room that doesn't exist says so", async () => {
      await page.locator("#join-code").fill("ABC234");
      await page.locator("#join-name").fill("nobody");
      await page.getByRole("button", { name: "Join room" }).click();
      await page.locator("p[role=alert]").waitFor();
      const text = await page.locator("p[role=alert]").textContent();
      assert(/invalid room code/i.test(text ?? ""), `unexpected error text: ${text}`);
      log.bad.length = 0; // that 401 was the point
      log.console.length = 0;
    });

    // ---- create a room ----
    let code = "";
    await step("create a room and enter it", async () => {
      await page.getByRole("tab", { name: "Create a room" }).click();
      await page.locator("#create-name").fill("jaden");
      await page.getByRole("button", { name: "Create room" }).click();
      await page.getByText("Room created").waitFor();
      code = (await page.locator("[data-room-code]").getAttribute("data-room-code")) ?? "";
      assert(/^[A-Z2-9]{6}$/.test(code), `bad room code ${code}`);
      await shot(page, "room-created-dark");
      await page.getByRole("button", { name: "Enter room" }).click();
      await page.waitForURL(`**${BASE_PATH}/room/${code}`);
      await page.getByText("Open Source Intelligence").locator("visible=true").first().waitFor();
      await page.waitForLoadState("networkidle");
      clean(log, "room");
      basePathOk(log);
      const current = await page.locator('[aria-current="true"]').textContent();
      assert(/Open Source Intelligence/.test(current ?? ""), "first section should be active");
    });

    await step("the page never sees the session cookie, only a realtime-scoped token", async () => {
      const html = await (await page.request.get(`${APP}/room/${code}`)).text();
      const cookie = (await context.cookies(APP)).find((c) => c.name === "ncl_session");
      assert(cookie && cookie.httpOnly, "session cookie missing or not httpOnly");
      assert(cookie.path === BASE_PATH, `session cookie path should be ${BASE_PATH}, got ${cookie.path}`);
      assert(!html.includes(cookie.value), "the session jwt is embedded in the room page");
      const tokens = html.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? [];
      assert(tokens.length > 0, "no realtime token in the page");
      for (const t of tokens) {
        const claims = JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
        assert(claims.scope === "realtime", "page token is not realtime-scoped");
      }
    });

    await step("security headers on the room page", async () => {
      const res = await page.request.get(`${APP}/room/${code}`);
      const csp = res.headers()["content-security-policy"] ?? "";
      assert(csp.includes("default-src 'self'") && csp.includes("object-src 'none'"), `csp: ${csp}`);
      assert(csp.includes(`connect-src 'self' http://127.0.0.1:${MOCK_PORT} ws://127.0.0.1:${MOCK_PORT}`), `connect-src wrong: ${csp}`);
      assert(res.headers()["x-content-type-options"] === "nosniff", "nosniff missing");
      assert(!("strict-transport-security" in res.headers()), "HSTS should not be sent over plain http");
    });

    await step("j / k walk the sections, ? opens the shortcut list, Esc closes it", async () => {
      await page.keyboard.press("j");
      assert(/Cryptography/.test((await page.locator('[aria-current="true"]').textContent()) ?? ""), "j did not move to the next section");
      await page.keyboard.press("k");
      assert(/Open Source Intelligence/.test((await page.locator('[aria-current="true"]').textContent()) ?? ""), "k did not move back");
      await page.keyboard.press("?");
      await page.locator("dialog[open]").getByText("Keyboard shortcuts").waitFor();
      await shot(page, "dialog-shortcuts-dark");
      await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({ state: "detached" }).catch(() => {});
      assert((await page.locator("dialog[open]").count()) === 0, "shortcut dialog still open");
      // the dialog is modal, so the theme toggle can't be reached while it's open
      await page.locator("[data-theme-toggle]").click();
      await page.keyboard.press("?");
      await page.locator("dialog[open]").getByText("Keyboard shortcuts").waitFor();
      await shot(page, "dialog-shortcuts-light");
      await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({ state: "detached" }).catch(() => {});
      await page.locator("[data-theme-toggle]").click();
    });

    await step("custom section through the dialog, then delete it", async () => {
      await page.getByRole("button", { name: "Add custom section" }).click();
      await page.locator("#prompt-dialog-input").fill("Scoreboard");
      await page.keyboard.press("Enter");
      await page.locator('[aria-current="true"]', { hasText: "Scoreboard" }).waitFor();
      await page.getByRole("button", { name: "Delete Scoreboard" }).click();
      await page.locator("dialog[open]").getByRole("button", { name: "Delete" }).click();
      await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => b.textContent.includes("Scoreboard")));
      assert(/Open Source Intelligence/.test((await page.locator('[aria-current="true"]').textContent()) ?? ""), "should fall back to the first section");
    });

    await step("add a question, run the stopwatch, insert the checklist", async () => {
      await page.getByRole("button", { name: "Add easy question" }).click();
      const card = page.locator("article").first();
      await card.waitFor();
      await card.getByRole("button", { name: "Start timer" }).click();
      await sleep(1400);
      const t = await card.locator("[data-timer]").textContent();
      assert(/0:0[1-3]/.test(t ?? ""), `timer did not run: ${t}`);
      await card.getByRole("button", { name: "Pause timer" }).click();
      const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("ncl:timer:")).length);
      assert(saved === 1, "timer not saved in localStorage");
      await card.getByRole("button", { name: /Insert OSINT checklist/ }).click();
      await card.locator(".ProseMirror", { hasText: "Reverse image search" }).waitFor();
      await sleep(1700); // the editor batches saves
      const doc = mock.tables.questions[0]?.ydoc_state;
      assert(typeof doc === "string" && doc.startsWith("\\x"), "notes were not saved through the api");
    });

    await step("flag check: lowercase gets the fix, Enter submits, the vote shows up", async () => {
      const card = page.locator("article").first();
      const answer = card.getByLabel("Your answer");
      await answer.fill("sky-abcd-1234");
      const fix = card.locator('[data-flag-check="fix"]');
      await fix.waitFor();
      assert(/uppercase/.test((await fix.textContent()) ?? ""), "wrong hint");
      await fix.getByRole("button", { name: "use SKY-ABCD-1234" }).click();
      assert((await answer.inputValue()) === "SKY-ABCD-1234", "suggestion not applied");
      await card.locator('[data-flag-check="ok"]').waitFor();
      await answer.press("Enter");
      await card.getByText("(you)").waitFor();
      assert(/SKY-ABCD-1234/.test((await card.textContent()) ?? ""), "leader missing");
      assert(mock.tables.answer_submissions.length === 1, "submission not stored");
    });

    await step("discussion message round-trips", async () => {
      const card = page.locator("article").first();
      await card.getByRole("button", { name: "Discussion" }).click();
      await card.getByLabel("Message", { exact: true }).fill("try base64 first");
      await card.getByLabel("Message", { exact: true }).press("Enter");
      await card.getByText("try base64 first").waitFor();
    });

    await step("marking it solved moves the sidebar count and the header tally", async () => {
      const card = page.locator("article").first();
      await card.getByLabel("Status").selectOption("solved");
      await page.getByText("1/1 solved").first().waitFor();
      const row = page.locator('[aria-current="true"]');
      await row.getByText("1/1").waitFor();
      await page.waitForLoadState("networkidle");
      clean(log, "room after edits");
      basePathOk(log);
      await shot(page, "room-dark");
      await page.locator("[data-theme-toggle]").click();
      await shot(page, "room-light");
    });

    await step("phone width: room has no horizontal scroll and the section list toggles", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await noHorizontalScroll(page);
      await shot(page, "room-phone-light");
      const bar = page.getByRole("button", { name: /Open Source Intelligence/ }).first();
      await bar.click();
      await page.locator("#room-nav").waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Cryptography" }).click();
      await page.locator("#room-nav").waitFor({ state: "hidden" });
      assert(/Cryptography/.test((await page.locator("h1").textContent()) ?? ""), "section did not change");
      await page.locator("[data-theme-toggle]").click();
      await shot(page, "room-phone-dark");
      await noHorizontalScroll(page);
      await page.setViewportSize({ width: 1280, height: 800 });
    });

    await step("copy invite link", async () => {
      await page.getByRole("button", { name: "Copy invite link" }).first().click();
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert(text === `${APP}?code=${code}`, `invite link: ${text}`);
    });

    // ---- two people ----
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    const l = watch(p);
    for (const one of [page, p]) one.setDefaultTimeout(10_000);
    const card = (who, n = 0) => who.locator("article").nth(n);
    const notes = (who) => card(who).locator(".ProseMirror").nth(1);
    const eventually = async (what, msg, ms = 5000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await what()) return;
      throw new Error(msg);
    };
    const type = async (who, text) => {
      await notes(who).click();
      await sleep(200);
      await who.keyboard.press("Control+End");
      await who.keyboard.type(text);
    };

    await step("a room's address without a session leads to the join form with the code", async () => {
      await p.goto(`${APP}/room/${code}`, { waitUntil: "networkidle" });
      assert((await p.locator("#join-code").inputValue()) === code, "the code was lost");
    });

    await step("a teammate joins with the code and sees both members", async () => {
      await p.goto(`${APP}?code=${code}`, { waitUntil: "networkidle" });
      assert((await p.locator("#join-code").inputValue()) === code, "invite link did not fill the code");
      await p.locator("#join-name").fill("teammate");
      await p.getByRole("button", { name: "Join room" }).click();
      await p.waitForURL(`**${BASE_PATH}/room/${code}`);
      await p.getByText("teammate").first().waitFor();
      await p.getByText("jaden").first().waitFor();
      await p.waitForLoadState("networkidle");
      clean(l, "teammate");
      const colors = mock.tables.room_members.map((m) => m.color);
      assert(new Set(colors).size === 2, `both have the same colour: ${colors}`);
      await page.getByText("teammate").first().waitFor();
    });

    await step("questions, votes, points and claims reach the teammate at once", async () => {
      await page.getByRole("button", { name: "Open Source Intelligence" }).click();
      // it's solved and folded up. open it again for the rest of the run
      await card(page).getByLabel("Status").selectOption("in_progress");
      for (const who of [page, p]) await card(who).getByRole("button", { name: "Expand question" }).click();
      await eventually(async () => (await card(p).getByLabel("Status").inputValue()) === "in_progress", "no new status");
      await page.getByRole("button", { name: "Add medium question" }).click();
      await eventually(async () => (await p.locator("article").count()) === 2, "no new question");
      await p.getByRole("button", { name: "Delete question" }).nth(1).click();
      await p.locator("dialog[open]").getByRole("button", { name: "Delete" }).click();
      await eventually(async () => (await page.locator("article").count()) === 1, "a deleted question stayed");
      await p.locator("dialog[open]").waitFor({ state: "detached" });

      await card(p).getByLabel("Your answer").fill("SKY-WXYZ-9999");
      await card(p).getByLabel("Your answer").press("Enter");
      await card(page).getByText("SKY-WXYZ-9999").first().waitFor();
      await card(p).getByRole("button", { name: "clear" }).click();
      await eventually(async () => !/WXYZ/.test(await card(page).textContent()), "a cleared vote stayed");

      await card(page).getByLabel("pts").fill("50");
      await card(page).getByLabel("pts").blur();
      await eventually(async () => (await card(p).getByLabel("pts").inputValue()) === "50", "points did not arrive");
      await card(p).getByLabel("pts").focus();
      await card(p).getByLabel("pts").blur();
      assert(mock.tables.questions[0].points === 50, "leaving the field wrote something back");
      await card(page).getByRole("button", { name: /^Claim it/ }).click();
      await card(p).getByRole("button", { name: /Claimed by jaden/ }).waitFor();
    });

    await step("both can write in the same notes", async () => {
      await type(page, " from jaden");
      await eventually(async () => /from jaden/.test(await notes(p).textContent()), "nothing arrived at the teammate");
      await type(p, " from teammate");
      await eventually(async () => /from teammate/.test(await notes(page).textContent()), "nothing came back");
    });

    await step("a section a teammate deletes goes away, also for who is looking at it", async () => {
      await page.getByRole("button", { name: "Add custom section" }).click();
      await page.locator("#prompt-dialog-input").fill("Tools");
      await page.keyboard.press("Enter");
      await p.getByRole("button", { name: "Delete Tools" }).click();
      await p.locator("dialog[open]").getByRole("button", { name: "Delete" }).click();
      await eventually(
        async () => /Open Source Intelligence/.test(await page.locator('[aria-current="true"]').textContent()),
        "still on the deleted section"
      );
      await card(page).waitFor();
    });

    await step("live updates go on after the connection's first heartbeat", async () => {
      await sleep(27_000);
      await page.getByRole("button", { name: "Add hard question" }).click();
      await eventually(async () => (await p.locator("article").count()) === 2, "no new question");
      clean(log, "room with a teammate");
      clean(l, "teammate");
    });

    await step("what happened while the connection was gone is there when it's back", async () => {
      mock.realtime.setDown(true);
      await page.getByRole("button", { name: "Add hard question" }).click();
      await type(page, " offline");
      await sleep(2000);
      assert((await p.locator("article").count()) === 2, "the connection wasn't really gone");
      mock.realtime.setDown(false);
      await eventually(async () => (await p.locator("article").count()) === 3, "the question is missing", 15_000);
      await eventually(async () => /offline/.test(await notes(p).textContent()), "the notes are missing", 15_000);
      log.console.length = l.console.length = 0;
    });

    await step("notes say so while the database is asleep, and are saved once it's back", async () => {
      mock.setAsleep(true);
      await type(page, " asleep");
      await card(page).getByText("Not saved yet").waitFor();
      mock.setAsleep(false);
      await eventually(async () => !(await card(page).getByText("Not saved yet").count()), "still not saved", 15_000);
      await p.reload({ waitUntil: "networkidle" });
      await eventually(async () => /asleep/.test(await notes(p).textContent()), "the text did not survive");
      for (const list of [log, l]) list.console.length = list.bad.length = 0;
    });

    await step("a stranger gets nothing out of the room", async () => {
      const question = mock.tables.questions[0].id;
      const section = mock.tables.sections[0].id;
      const submission = mock.tables.answer_submissions[0].id;
      const calls = [
        ["GET", `/api/questions?section_id=${section}`],
        ["GET", `/api/questions/${question}/doc`],
        ["PUT", `/api/questions/${question}/doc`, { state: "AAA=" }],
        ["PATCH", `/api/questions/${question}`, { points: 1 }],
        ["DELETE", `/api/questions/${question}`],
        ["POST", "/api/questions", { section_id: section, difficulty: "easy" }],
        ["GET", `/api/answers?question_id=${question}`],
        ["PUT", "/api/answers", { question_id: question, value: "x", confidence: 50 }],
        ["POST", "/api/answers/strike", { submission_id: submission }],
        ["POST", "/api/answers/lock", { question_id: question, value: "x" }],
        ["GET", `/api/discussion?question_id=${question}`],
        ["POST", "/api/discussion", { question_id: question, body: "hi" }],
        ["DELETE", `/api/sections/${section}`],
      ];
      const before = JSON.stringify([mock.tables.questions, mock.tables.answer_submissions, mock.tables.answer_strikes, mock.tables.sections.slice(0, 10)]);
      const ask = async (c, method, url, data, csrf = true) => {
        const token = (await c.cookies(APP)).find((k) => k.name === "ncl_csrf")?.value;
        const res = await c.request.fetch(APP + url, { method, data, headers: csrf ? { "x-csrf-token": token } : {} });
        // the chat answers every room, with its own messages only
        if (res.ok() && url.includes("discussion?")) return (await res.json()).messages.length ? "messages" : 404;
        assert(/no-store/.test(res.headers()["cache-control"] ?? ""), `${url} may be cached`);
        return res.status();
      };

      const nobody = await browser.newContext();
      await (await nobody.newPage()).goto(APP);
      for (const [method, url, data] of calls) {
        const status = await ask(nobody, method, url, data);
        assert(status === 401, `${method} ${url} without a session: ${status}`);
      }
      const made = await ask(nobody, "POST", "/api/rooms/create", { display_name: "stranger" });
      assert(made === 200, `no second room: ${made}`);
      for (const [method, url, data] of calls) {
        const status = await ask(nobody, method, url, data);
        assert(status === 404, `${method} ${url} from another room: ${status}`);
      }
      for (const [method, url, data] of calls.filter((c) => c[0] !== "GET")) {
        const status = await ask(ctx, method, url, data, false);
        assert(status === 403, `${method} ${url} without the csrf header: ${status}`);
      }
      await nobody.close();
      const after = JSON.stringify([mock.tables.questions, mock.tables.answer_submissions, mock.tables.answer_strikes, mock.tables.sections.slice(0, 10)]);
      assert(before === after, "something was changed");
    });

    await step("two saves of the same notes at once keep both", async () => {
      const q = mock.tables.questions[1].id;
      const Y = require("yjs");
      const update = (text) => {
        const doc = new Y.Doc();
        doc.getText("t").insert(0, text);
        return Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
      };
      const token = (await ctx.cookies(APP)).find((k) => k.name === "ncl_csrf").value;
      const put = (state) =>
        ctx.request.put(`${APP}/api/questions/${q}/doc`, { data: { state }, headers: { "x-csrf-token": token } });
      const all = await Promise.all(["one", "two", "three"].map((t) => put(update(t))));
      assert(all.every((r) => r.ok()), `statuses ${all.map((r) => r.status())}`);
      const doc = new Y.Doc();
      const { state } = await (await ctx.request.get(`${APP}/api/questions/${q}/doc`)).json();
      Y.applyUpdate(doc, Buffer.from(state, "base64"));
      const text = doc.getText("t").toString();
      assert(["one", "two", "three"].every((t) => text.includes(t)), `only ${text} is left`);
    });

    await step("a session in use is renewed, one that's gone is announced", async () => {
      const { SignJWT, decodeJwt } = await import("jose");
      const cookie = (await ctx.cookies(APP)).find((k) => k.name === "ncl_session");
      const claims = decodeJwt(cookie.value);
      const old = await new SignJWT({ ...claims, iat: claims.iat - 7 * 3600 })
        .setProtectedHeader({ alg: "HS256" })
        .sign(new TextEncoder().encode(ENV.SUPABASE_JWT_SECRET));
      await ctx.addCookies([{ ...cookie, value: old }]);
      await p.keyboard.press("Escape");
      await p.getByRole("button", { name: "Cryptography" }).click(); // pings at once
      await eventually(async () => {
        const now = (await ctx.cookies(APP)).find((k) => k.name === "ncl_session");
        return decodeJwt(now.value).iat >= claims.iat;
      }, "not renewed");
      // a second tab: its session was renewed elsewhere, its own token wasn't
      const tab = await ctx.newPage();
      await tab.goto(`${APP}/room/${code}`, { waitUntil: "networkidle" });
      const ping = async (name) => {
        const answer = tab.waitForResponse((r) => r.url().endsWith("/api/presence") && r.request().method() === "POST");
        await tab.getByRole("button", { name }).click();
        return Boolean((await (await answer).json()).token);
      };
      assert(!(await ping("Cryptography")), "a new token without need");
      await tab.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 7 * 3600_000;
      });
      assert(await ping("Log Analysis"), "a tab that's been open for long got no new token");
      await tab.close();
      await ctx.clearCookies({ name: "ncl_session" });
      await p.getByRole("button", { name: "Open Source Intelligence" }).click();
      await p.getByText("Your session has expired").waitFor();
      await ctx.close();
    });

    await step("leave frees the seat and lands on the landing page", async () => {
      await page.getByRole("button", { name: "Leave" }).click();
      await page.waitForURL(`**${BASE_PATH}`);
      await page.getByRole("heading", { name: "Practice NCL as a team" }).waitFor();
      assert(!(await page.getByText("Back to room").count()), "still offered to go back after leaving");
      assert(!mock.tables.room_members.some((m) => m.display_name === "jaden"), "leaving did not drop the member row");
    });

    await context.close();
  } finally {
    await browser.close();
    next.kill("SIGTERM");
    await mock.close();
  }

  console.log(`\n${passed} passed, ${failures.length} failed. screenshots in ${SHOTS}`);
  if (failures.length) {
    console.log(serverOut.split("\n").filter((l) => /error|warn/i.test(l)).slice(-10).join("\n"));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
