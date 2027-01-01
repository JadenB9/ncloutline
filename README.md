# NCL Arena

Collaborative team workspace for practicing National Cyber League challenges. Real-time shared notes (Tiptap + Yjs), per-user answer voting with a team-confidence bar, strike votes for wrong answers, per-question discussion threads, and live presence. Up to **7 collaborators per room**.

**Production:** https://j4den.com/NCLtest
**Stack:** Next.js 15 (App Router) · React 19 · Supabase (Postgres + Realtime + RLS) · Tiptap + Yjs (over Supabase broadcast channels) · jose JWT · argon2id token hashing · Tailwind · shadcn/ui primitives · Vercel.

---

## What you (the human) have to do by hand

I wired up everything that can be automated from code. The rest lives on external dashboards, so you have to run these once.

### 1. Supabase project

1. Go to https://supabase.com/dashboard and create a new project. Pick a region close to you.
2. Once it boots, open **Settings → API Keys** and copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **publishable key** (`sb_publishable_...`) → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **secret key** (`sb_secret_...`) → `SUPABASE_SERVICE_ROLE_KEY` (server-only, never ship to the browser)
   - An older project has an `anon` and a `service_role` key instead. Supabase is phasing those out around the start of 2027; the new keys go into the same two variables.
3. Open **Settings → JWT Keys** and copy the **legacy JWT secret** → `SUPABASE_JWT_SECRET`. Don't revoke it when you switch to the new API keys.
   - This is the critical one: our app signs its own session JWT with this secret so Supabase RLS policies can read our custom room claims via `auth.jwt()`.
4. Open **SQL Editor → New query**, paste the contents of `supabase/migrations/0001_init.sql`, run.
5. Repeat for the rest of `supabase/migrations/` in order (`0002_rls.sql`, `0003_fix_view_security_invoker.sql`, `0004_read_only_client_grants.sql`, `0005_rate_limit_and_rooms.sql`).
6. Open **Database → Publications → supabase_realtime**. The migration already enabled realtime on the right tables, but double-check that these tables are toggled on: `sections`, `questions`, `answer_submissions`, `answer_strikes`, `discussion_messages`, `activity_events`, `room_members`.
7. (Optional) **Database → Jobs**: schedule the cleanup: `select cleanup_rate_limits();` every hour, or ignore it and a row-count task will do it lazily.

### 2. Local dev

```bash
cd ncloutline
bun install
cp .env.example .env.local
# paste the Supabase values from step 1 above
bun dev
# http://localhost:3000
```

Leave `NEXT_PUBLIC_BASE_PATH` empty for local; the app will run at `/` on port 3000.

### 3. GitHub repo

```bash
# from the project dir
git add -A
git commit -m "initial NCL Arena scaffold"
gh repo create ncloutline --private --source=. --push   # or --public
```

### 4. Vercel project

1. https://vercel.com/new → Import the `ncloutline` GitHub repo.
2. Framework preset: **Next.js**. Root directory: **./**. Build & output: defaults.
3. Before the first deploy, go to **Project Settings → Environment Variables** and add these from `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_JWT_SECRET`
   - `NEXT_PUBLIC_BASE_PATH` = `/NCLtest`  ← important for production
   - `NCL_PROXY_SECRET` = any long random string, the same one as on j4den.com (step 5)
4. Click **Deploy**.
5. Copy your Vercel production URL. It'll look like `https://ncloutline-<hash>.vercel.app` or, if you set a custom one, `https://ncl-arena.vercel.app`. **Remember this URL** — step 5 needs it.
6. Every future `git push origin main` auto-deploys.

### 5. Hook it up to `j4den.com/NCLtest`

j4den.com runs on Cloudflare Pages, and the worker in the j4den repo (`frontend/public/_worker.js`) passes everything under `/NCLtest` on to Vercel. It also adds the link home in the corner.

1. Check that the address in the worker is your Vercel URL from step 4.5.
2. Set `NCL_PROXY_SECRET` in the Pages project to the same value as on Vercel. With it the app believes the visitor's address the worker sends along. Without it everyone shares one rate limit.
3. Publish the j4den repo, then visit https://j4den.com/NCLtest.

That's it. Future iterations: push to `main` on the `ncloutline` repo → Vercel redeploys → j4den.com proxies through automatically, no j4den.com redeploy needed.

`vercel.json` makes Vercel start every build from nothing and try a failed one once more. At the end of December 2026 updates that built fine on GitHub kept failing on Vercel, which starts from what an earlier build left behind, and the site stayed on an old version without a word. After an update, look whether Vercel's check on the commit is green.

---

## How the features map to the code

| Feature                  | Files |
| ------------------------ | ----- |
| Landing (create/join)    | `app/page.tsx`, `components/landing/*`, `app/api/rooms/{create,join}/route.ts` |
| Room workspace layout    | `app/room/[code]/page.tsx`, `components/room/RoomShell.tsx` |
| Section list / add / delete | `components/room/SectionList.tsx`, `app/api/sections/*` |
| Question cards + CRUD    | `components/room/QuestionColumn.tsx`, `components/room/QuestionCard.tsx`, `app/api/questions/*` |
| Tiptap + Yjs collab      | `components/editor/CollabEditor.tsx`, `lib/shared-doc.ts` (load, save, live edits), `app/api/questions/[id]/doc/route.ts` |
| Live updates of everything else | `lib/live.ts` (one channel per room), `lib/supabase/client.ts` (the token that lets it see the room) |
| Answer voting + confidence | `components/room/QuestionCard.tsx` (AnswerSection), `app/api/answers/route.ts`, `question_answer_groups` SQL view |
| Strike votes             | `app/api/answers/strike/route.ts` |
| "Lock as final"          | `app/api/answers/lock/route.ts` |
| Discussion threads       | `app/api/discussion/route.ts`, `Discussion` component in QuestionCard |
| Presence + live cursors  | `components/room/PresenceList.tsx`, Tiptap `CollaborationCursor`, `app/api/presence/route.ts` |
| Activity feed            | `components/room/ActivityFeed.tsx`, `lib/live.ts` |
| Rate limiting            | `lib/ratelimit.ts` + `check_rate_limit()` SQL function (Supabase Postgres, no Upstash) |
| CSRF                     | `lib/auth/csrf.ts` + `middleware.ts` double-submit cookie |
| JWT session              | `lib/auth/jwt.ts` (signed with `SUPABASE_JWT_SECRET` so RLS can read it), renewed by `app/api/presence/route.ts` while the room is open |
| CSP + security headers   | `middleware.ts` |
| Light / dark theme       | `lib/theme.ts`, pre-paint script in `app/layout.tsx`, tokens in `app/globals.css` |
| Flag format check        | `lib/flag-format.ts` (answer box in QuestionCard) |
| Per-question stopwatch   | `lib/timer.ts` (QuestionCard header) |
| Notes templates per module | `lib/templates.ts` |
| Scoreboard counts        | `lib/summary.ts`, `app/api/summary/route.ts` |
| Keyboard shortcuts       | `components/room/RoomShell.tsx` (`j` / `k` sections, `?` list, `Esc` close) |

## Theme

Dark is the default. Light is `<html data-theme="light">`, the same marker j4den.com uses, and the choice is saved in `localStorage.theme` so it carries across the site. With nothing saved it follows the device. A small script in `<head>` sets the attribute before paint, and the sun/moon button in the header flips it. Colors are CSS variables in `app/globals.css`, so the Tailwind token names (`bg-bg-panel`, `text-text-primary`, ...) work in both modes.

Type is JetBrains Mono for headings and codes, Inter for body, loaded through `next/font`. Border radius stays small and presence uses 6px dots rather than badge pills.

## Deviations from the original spec (and why)

- **`@upstash/ratelimit` → Postgres rate limiter.** You asked to drop Upstash. `lib/ratelimit.ts` calls the `check_rate_limit()` SQL function. Fails open on DB error so a blip can't lock everyone out.
- **`argon2-browser` → `@node-rs/argon2`.** Browser argon2 ships a WASM blob via CSP-hostile paths; the Node/Rust binding is faster, server-only (token hashing shouldn't happen in a browser anyway), and works natively on Vercel Fluid Compute.
- **`ydoc_state` is one bytea column per question, not one per field.** The Tiptap `Collaboration` extension supports multiple named fragments in a single Y.Doc. One shared document per question keeps awareness channels (cursors) unified across prompt / notes. Matches the schema you shipped with (`ydoc_state bytea`).
- **Room cap: 7 users.** Enforced in `app/api/rooms/join/route.ts`. Tiptap `CollaborationCursor` and Supabase Realtime both handle this count comfortably.
- **`flag` field is no longer Tiptap.** It's the final team-agreed answer, written via the "Lock as final" button once team confidence crosses 75%. Per-user drafts are in `answer_submissions`.

## Team confidence algorithm (inside `question_answer_groups` view)

For a given question, group all non-dismissed submissions by normalized value, then:

```
team_confidence = clamp(
  avg_personal_confidence * (agreers / total_submissions)
  + (agreers - 1) * 8,
  0, 100
)
```

A lone vote at 90% scores lower than three people at 70%. The design discourages single-voice lock-ins. "Lock as final" unlocks at `team_confidence ≥ 75`.

## Commands

```bash
bun dev          # dev server at http://localhost:3000
bun run build    # production build (run once before first deploy to sanity-check)
bun run start    # start a built server locally
bun run lint     # ESLint
bun run typecheck # tsc --noEmit
bun test         # unit tests (live updates, shared notes, flag check, timer, templates, summary, jwt, csrf, csp)
```

### End-to-end run

`tests/e2e/run.mjs` drives a production build with Playwright against a small mock of Supabase (`tests/e2e/mock-supabase.mjs`, with the realtime half in `mock-realtime.mjs`), so it needs no real project. It checks both themes, a 390px phone layout, the `/NCLtest` base path for assets and fonts, the main room flows, and two people in one room: what each sees of the other, a lost connection, a sleeping database, an expired session, and that somebody from another room gets nothing. Build with the mock URL baked in, then run it (the header of the script has the exact commands). Playwright is not a dependency here; set `PLAYWRIGHT_MODULE` to an install of it, and `E2E_CHANNEL=chrome` (or `msedge`) to use the browser you have.

### Dependency overrides

`package.json` pins `prosemirror-view` (paste XSS fix) and a few build-tool packages (`postcss`, `source-map-js`, `brace-expansion`) to patched versions. What is left in `bun audit` is `minimatch` inside ESLint, which only runs on your own machine.
