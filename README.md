# NCL Arena

Collaborative team workspace for practicing National Cyber League challenges. Real-time shared notes (Tiptap + Yjs), per-user answer voting with a team-confidence bar, strike votes for wrong answers, per-question discussion threads, and live presence. Up to **7 collaborators per room**.

**Production:** https://j4den.com/NCLtest
**Stack:** Next.js 15 (static export) · React 19 · Tiptap + Yjs · Tailwind · shadcn/ui primitives. The rooms run on Cloudflare Workers, a Durable Object each.

Until January 2027 this was a Next.js server on Vercel with the rooms in Supabase. Now there are no keys, no accounts and no second host to look after.

## Where things are

This repo is the two pages: the start page and the room. `bun run build` writes them to `out/` as plain files, and j4den.com serves those.

The rooms themselves, with everything under `/NCLtest/api/`, are in the [j4den repo](https://github.com/JadenB9/j4den): [`workers/multiplayer/src/ncl.js`](https://github.com/JadenB9/j4den/blob/main/workers/multiplayer/src/ncl.js), tests next to it. Each room has a small database of its own there and holds a socket to everybody in it. Who may do what, the limits and the passwords are all decided there, not here.

## Putting a change online

```bash
bun run build                          # here
node scripts/ncl.mjs ../ncloutline     # in the j4den repo, then commit and push that one
```

A push to this repo alone changes nothing on the site. When a change needs something new from the rooms, publish the worker first and the pages after it.

## Local dev

```bash
# in the j4den repo, after npm ci
cd workers/multiplayer && npx wrangler dev --port 8788

# here
bun install
bun dev          # http://localhost:3000/NCLtest
```

Rooms made like this stay on your machine. `ROOMS_URL` names another address for the rooms.

```bash
bun run build     # the pages, as files, in out/
bun run start     # serves out/ the way the site does
bun run lint      # ESLint
bun run typecheck # tsc --noEmit
bun test          # unit tests (live connection, shared notes, flag check, timer, templates)
```

### End-to-end run

`tests/e2e/run.mjs` drives the built pages with Playwright against the real room server from a copy of the j4den repo, all on your own machine. It checks both themes, a 390px phone layout, the `/NCLtest` base path for assets and fonts, the main room flows, and two people in one room: what each sees of the other, a lost connection, a server that doesn't answer, and an expired session.

```bash
bun run build
J4DEN=../j4den node tests/e2e/run.mjs
```

Playwright is not a dependency here; set `PLAYWRIGHT_MODULE` to an install of it, and `E2E_CHANNEL=chrome` (or `msedge`) to use the browser you have.

## How the features map to the code

| Feature                  | Files |
| ------------------------ | ----- |
| Landing (create/join)    | `app/page.tsx`, `components/landing/*` |
| Finding out which room it is | `app/room/page.tsx`, `components/room/RoomLoader.tsx` |
| Room workspace layout    | `components/room/RoomShell.tsx` |
| Section list / add / delete | `components/room/SectionList.tsx` |
| Question cards + CRUD    | `components/room/QuestionColumn.tsx`, `components/room/QuestionCard.tsx` |
| Tiptap + Yjs collab      | `components/editor/CollabEditor.tsx`, `lib/shared-doc.ts` (load, save, live edits) |
| The socket to the room   | `lib/live.ts` |
| Requests                 | `send` in `lib/api-path.ts` |
| Answer voting, strikes, "Lock as final" | `components/room/QuestionCard.tsx` (AnswerSection) |
| Discussion threads       | `Discussion` in `components/room/QuestionCard.tsx` |
| Presence + live cursors  | `components/room/PresenceList.tsx`, Tiptap `CollaborationCursor` |
| Activity feed            | `components/room/ActivityFeed.tsx` |
| Light / dark theme       | `lib/theme.ts`, pre-paint script in `app/layout.tsx`, tokens in `app/globals.css` |
| Flag format check        | `lib/flag-format.ts` (answer box in QuestionCard) |
| Per-question stopwatch   | `lib/timer.ts` (QuestionCard header) |
| Notes templates per module | `lib/templates.ts` |
| Keyboard shortcuts       | `components/room/RoomShell.tsx` (`j` / `k` sections, `?` list, `Esc` close) |

## Theme

Dark is the default. Light is `<html data-theme="light">`, the same marker j4den.com uses, and the choice is saved in `localStorage.theme` so it carries across the site. With nothing saved it follows the device. A small script in `<head>` sets the attribute before paint, and the sun/moon button in the header flips it. Colors are CSS variables in `app/globals.css`, so the Tailwind token names (`bg-bg-panel`, `text-text-primary`, ...) work in both modes.

Type is JetBrains Mono for headings and codes, Inter for body, loaded through `next/font`. Border radius stays small and presence uses 6px dots rather than badge pills.

## Things worth knowing

- **One Yjs document per question.** The prompt and the notes are two fragments of it, so there is one set of cursors. The pages send each other every keystroke and save now and then; the room merges what it gets with what it has, so two who save at once both keep their text.
- **`flag` is not part of it.** It's the final answer the team agreed on, written with "Lock as final" once the team confidence reaches 75%.
- **The session is a cookie** scripts can't read. It lasts a day, and a room that is open renews it.

## Team confidence

For a question, all answers that weren't dismissed are grouped by their text without regard to case, then:

```
team_confidence = clamp(
  avg_personal_confidence * (agreers / total_submissions)
  + (agreers - 1) * 8,
  0, 100
)
```

A lone vote at 90% scores lower than three people at 70%. The design discourages single-voice lock-ins.

### Dependency overrides

`package.json` pins `prosemirror-view` (paste XSS fix) and a few build-tool packages (`postcss`, `source-map-js`, `brace-expansion`) to patched versions. What is left in `bun audit` is `minimatch` inside ESLint, which only runs on your own machine.
