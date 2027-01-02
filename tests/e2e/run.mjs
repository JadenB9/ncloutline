// drives the built app with playwright against the real room server: create a
// room, walk the sections, add a question, use the timer, the checklist,
// the flag check, voting, discussion, the dialogs and shortcuts, in both
// themes and at phone width, checking for console errors, failed requests
// and assets that forget the base path on the way. then a teammate joins, and
// each has to see what the other does, also after a lost connection, a server
// that doesn't answer and an expired session. who may do what is tested in the
// j4den repo, next to the server.
//
//   bun run build
//   J4DEN=<the j4den repo, after npm ci> node tests/e2e/run.mjs
//
// it runs that repo's worker with wrangler, on this machine and with an empty
// database that is thrown away afterwards.
//
// playwright isn't a dependency of this repo; point PLAYWRIGHT_MODULE at an
// install of it (defaults to "playwright" on the resolution path). set
// E2E_CHANNEL to chrome or msedge to use the browser that's installed instead
// of playwright's own. E2E_SHOTS is where the screenshots go.

import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { serve } from "../../scripts/serve.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

if (!process.env.J4DEN) {
  console.error("Set J4DEN to a copy of the j4den repo: the server that keeps the rooms is in there.");
  process.exit(1);
}
const J4DEN = path.resolve(process.env.J4DEN);
const PORT = Number(process.env.E2E_PORT || 3001);
const BASE_PATH = "/NCLtest";
const ORIGIN = `http://localhost:${PORT}`;
const APP = ORIGIN + BASE_PATH;
const SHOTS = process.env.E2E_SHOTS || path.join(os.tmpdir(), "ncl-arena-e2e");
mkdirSync(SHOTS, { recursive: true });

// the favicon is the site's, one level up, and isn't here on localhost. the
// other one is prosemirror putting a cursor back between two list items.
const IGNORE = /\/favicon\.ico|TextSelection endpoint/;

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

async function main() {
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL });
  const { startWrangler } = await import(pathToFileURL(path.join(J4DEN, "workers/api/test/dev-server.mjs")).href);
  const rooms = await startWrangler({ cwd: path.join(J4DEN, "workers/multiplayer"), port: 8788, readyPath: "/healthz" });
  const app = await serve({ port: PORT, rooms: rooms.base });
  // what the server has, asked for as the person whose browser this is
  const api = async (who, url) => (await who.request.get(`${APP}/api${url}`)).json();

  try {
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

    await step("the session is out of reach for scripts", async () => {
      const cookie = (await context.cookies(APP + "/")).find((c) => c.name === "ncl_session");
      assert(cookie && cookie.httpOnly, "session cookie missing or not httpOnly");
      assert(cookie.path === BASE_PATH, `session cookie path should be ${BASE_PATH}, got ${cookie.path}`);
      const answer = JSON.stringify([await api(page, "/room"), await api(page, "/presence")]);
      assert(!answer.includes(cookie.value.split(".")[1]), "the server hands out the token");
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

    let question;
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
      const { sections } = await api(page, "/sections");
      [question] = (await api(page, `/questions?section_id=${sections[0].id}`)).questions;
      assert((await api(page, `/questions/${question.id}/doc`)).state, "notes were not saved");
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
      assert((await api(page, `/answers?question_id=${question.id}`)).submissions.length === 1, "submission not stored");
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
      const colors = (await api(p, "/presence")).members.map((m) => m.color);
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
      const { events } = await api(p, "/activity");
      assert(events.filter((e) => e.verb === "updated_question").length === 2, "leaving the field wrote something back");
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
      app.setDown(true);
      await page.getByRole("button", { name: "Add hard question" }).click();
      await type(page, " offline");
      await sleep(2000);
      assert((await p.locator("article").count()) === 2, "the connection wasn't really gone");
      app.setDown(false);
      await eventually(async () => (await p.locator("article").count()) === 3, "the question is missing", 15_000);
      await eventually(async () => /offline/.test(await notes(p).textContent()), "the notes are missing", 15_000);
      log.console.length = l.console.length = 0;
    });

    await step("notes say so while the server doesn't answer, and are saved once it's back", async () => {
      app.setAsleep(true);
      await type(page, " asleep");
      await card(page).getByText("Not saved yet").waitFor();
      app.setAsleep(false);
      await eventually(async () => !(await card(page).getByText("Not saved yet").count()), "still not saved", 15_000);
      await p.reload({ waitUntil: "networkidle" });
      await eventually(async () => /asleep/.test(await notes(p).textContent()), "the text did not survive");
      for (const list of [log, l]) list.console.length = list.bad.length = 0;
    });

    await step("a session that's gone is announced", async () => {
      await ctx.clearCookies({ name: "ncl_session" });
      await p.keyboard.press("Escape");
      await p.getByRole("button", { name: "Cryptography" }).click();
      await p.getByText("Your session has expired").waitFor();
      await ctx.close();
    });

    await step("a server that doesn't answer is no wrong room code", async () => {
      app.setAsleep(true);
      await page.reload();
      await page.getByText("is unavailable").waitFor();
      await page.getByText("can't reach its server").waitFor();
      await shot(page, "room-unavailable");
      app.setAsleep(false);
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByText("Open Source Intelligence").locator("visible=true").first().waitFor();
      log.console.length = log.bad.length = 0;
    });

    await step("leave frees the seat and lands on the landing page", async () => {
      await page.getByRole("button", { name: "Leave" }).click();
      await page.waitForURL(`**${BASE_PATH}`);
      await page.getByRole("heading", { name: "Practice NCL as a team" }).waitFor();
      assert(!(await page.getByText("Back to room").count()), "still offered to go back after leaving");
      assert((await api(page, "/me")) === null, "still in the room after leaving");
    });

    await context.close();
  } finally {
    await browser.close();
    app.close();
    rooms.stop();
  }

  console.log(`\n${passed} passed, ${failures.length} failed. screenshots in ${SHOTS}`);
  if (failures.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
