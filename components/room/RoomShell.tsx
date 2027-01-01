"use client";

import { Fragment, useEffect, useLayoutEffect, useState, useCallback, useRef } from "react";
import { Check, ChevronDown, Keyboard, Link2, Menu, X } from "lucide-react";
import { SectionList } from "@/components/room/SectionList";
import { QuestionColumn } from "@/components/room/QuestionColumn";
import { ActivityFeed } from "@/components/room/ActivityFeed";
import { PresenceList, type Member } from "@/components/room/PresenceList";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ConfirmDialog, Dialog, PromptDialog } from "@/components/ui/dialog";
import { setRoomToken } from "@/lib/supabase/client";
import { connectRoom, onBack, onRows } from "@/lib/live";
import { BACKEND_ASLEEP_MSG } from "@/lib/constants";
import { apiPath, inviteLink } from "@/lib/api-path";
import { saveOpenDocs } from "@/lib/shared-doc";
import { csrfFetch } from "@/lib/auth/csrf-client";
import type { RoomSummary } from "@/lib/summary";

export type Me = {
  room_id: string;
  room_code: string;
  fingerprint: string;
  display_name: string;
  color: string;
  token: string;
};

export type Section = {
  id: string;
  name: string;
  category_key: string | null;
  is_custom: boolean;
  order_index: number;
};

export type RoomFetch = (url: string, init?: RequestInit) => Promise<Response>;

const RENEW_TOKEN_MS = 6 * 60 * 60 * 1000; // it's good for 24 hours
const SESSION_OVER = "Your session has expired. Leave and rejoin the room.";

// turn a failed write into something worth showing the user
async function describeFailure(res: Response) {
  if (res.status === 0) return "Network error. Your last change wasn't saved.";
  if (res.status >= 502 && res.status <= 504) return BACKEND_ASLEEP_MSG;
  if (res.status === 401) return SESSION_OVER;
  if (res.status === 429) return "Too many changes at once. Wait a moment and try again.";
  const data = (await res.clone().json().catch(() => null)) as { error?: string } | null;
  return `Couldn't save that change${data?.error ? ` (${data.error})` : ""}.`;
}

// shortcuts only fire when nobody is typing: not in a field, not in one of
// the tiptap editors, and not while a dialog is up
function typingSomewhere(target: EventTarget | null) {
  if (document.querySelector("dialog[open]")) return true;
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])"));
}

export function RoomShell({ me, initialSections }: { me: Me; initialSections: Section[] }) {
  const [sections, setSections] = useState<Section[]>(initialSections);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(
    initialSections[0]?.id ?? null
  );
  const [members, setMembers] = useState<Member[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [summary, setSummary] = useState<RoomSummary | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [removing, setRemoving] = useState<Section | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  // every write in the room goes through here, so it's the one place that
  // tells the user when something didn't save. a network failure comes back
  // as a status-0 Response so callers only ever have to check res.ok.
  const roomFetch = useCallback<RoomFetch>(async (url, init = {}) => {
    const res = await csrfFetch(url, init).catch(() => Response.error());
    if (!res.ok) setNotice(await describeFailure(res));
    return res;
  }, []);

  const tokenSince = useRef(0);
  // the realtime connection carries our room token, so RLS lets it see the
  // room. a layout effect, because the components below subscribe in effects
  // of their own and those run before an ordinary one up here.
  useLayoutEffect(() => {
    setRoomToken(me.token);
    tokenSince.current = Date.now();
  }, [me.token]);

  useEffect(() => connectRoom(me.room_id), [me.room_id]);

  // sections teammates add or remove
  useEffect(() => {
    const offRows = onRows("sections", (change) => {
      if (change.type === "DELETE") return setSections((prev) => prev.filter((s) => s.id !== change.id));
      const row = change.row as unknown as Section;
      setSections((prev) =>
        prev.some((s) => s.id === row.id)
          ? prev.map((s) => (s.id === row.id ? row : s))
          : [...prev, row].sort((a, b) => a.order_index - b.order_index)
      );
    });
    const offBack = onBack(async () => {
      const res = await fetch(apiPath("/api/sections")).catch(() => null);
      if (res?.ok) setSections(((await res.json()) as { sections: Section[] }).sections);
    });
    return () => {
      offRows();
      offBack();
    };
  }, []);

  // the section someone is looking at can go away under them
  const activeGone = activeSectionId !== null && !sections.some((s) => s.id === activeSectionId);
  useEffect(() => {
    if (activeGone) setActiveSectionId(sections[0]?.id ?? null);
  }, [activeGone, sections]);

  // solved / total per section and the points tally in the header
  const loadSummary = useCallback(async () => {
    const res = await fetch(apiPath("/api/summary")).catch(() => null);
    if (!res?.ok) return;
    setSummary((await res.json()) as RoomSummary);
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary, sections.length]);

  // a question changing anywhere in the room (someone else solving one in a
  // section we're not looking at) moves the counts too
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // every save of the notes updates the row as well, and doesn't count
    const counted = new Map<string, string>();
    const offRows = onRows("questions", (change) => {
      if (change.type === "DELETE") {
        counted.delete(change.id);
      } else {
        const now = `${change.row.status} ${change.row.points}`;
        if (counted.get(change.row.id) === now) return;
        counted.set(change.row.id, now);
      }
      // a burst of edits becomes one reload
      if (timer) clearTimeout(timer);
      timer = setTimeout(loadSummary, 400);
    });
    const offBack = onBack(loadSummary);
    return () => {
      if (timer) clearTimeout(timer);
      offRows();
      offBack();
    };
  }, [loadSummary]);

  // presence heartbeat so the PresenceList has accurate last_seen_at. the
  // answer brings a new token when the session was renewed. tabs share the
  // session but not the token, so a tab whose own is getting old asks for one.
  useEffect(() => {
    const tick = async () => {
      const renew = Date.now() - tokenSince.current > RENEW_TOKEN_MS;
      const res = await csrfFetch("/api/presence", {
        method: "POST",
        body: JSON.stringify({ section_id: activeSectionId, renew }),
      }).catch(() => null);
      if (res?.status === 401) setNotice(SESSION_OVER);
      if (!res?.ok) return;
      const data = (await res.json().catch(() => null)) as { token?: string } | null;
      if (data?.token) {
        setRoomToken(data.token);
        tokenSince.current = Date.now();
      }
    };
    tick();
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, [activeSectionId]);

  // keyboard: j / k walk the sections, ? lists the shortcuts, Esc closes the
  // phone section list
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setNavOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typingSomewhere(e.target)) return;
      if (e.key === "?") {
        e.preventDefault();
        setHelpOpen(true);
        return;
      }
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        setActiveSectionId((cur) => {
          if (sections.length === 0) return cur;
          const i = sections.findIndex((s) => s.id === cur);
          const next = e.key === "j" ? Math.min(sections.length - 1, i + 1) : Math.max(0, i - 1);
          return sections[next]?.id ?? cur;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sections]);

  const activeSection = sections.find((s) => s.id === activeSectionId) ?? null;

  async function addSection(name: string) {
    setAddOpen(false);
    const res = await roomFetch("/api/sections", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { section: Section };
    // add it ourselves rather than waiting on the realtime echo
    setSections((prev) => (prev.some((s) => s.id === data.section.id) ? prev : [...prev, data.section]));
    setActiveSectionId(data.section.id);
  }

  async function removeSection(section: Section) {
    setRemoving(null);
    if (!section.is_custom) return;
    const res = await roomFetch(`/api/sections/${section.id}`, { method: "DELETE" });
    if (res.ok) setSections((prev) => prev.filter((s) => s.id !== section.id));
  }

  async function logout() {
    await saveOpenDocs();
    await csrfFetch("/api/me", { method: "DELETE" }).catch(() => {});
    // a plain "/" would leave the app for the j4den.com home page
    window.location.href = apiPath("/");
  }

  function selectSection(id: string) {
    setActiveSectionId(id);
    setNavOpen(false);
  }

  return (
    <div className="min-h-screen flex flex-col">
      <RoomHeader
        roomCode={me.room_code}
        me={me}
        summary={summary}
        onLogout={logout}
        onHelp={() => setHelpOpen(true)}
      />

      {notice && (
        <div
          role="alert"
          className="px-4 py-2 flex items-start gap-3 border-b border-accent-red/40 bg-accent-red/10 text-[13px] text-text-primary"
        >
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="-m-1 p-1 text-text-secondary hover:text-text-primary"
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* below lg the sidebar collapses behind this bar */}
      <button
        type="button"
        onClick={() => setNavOpen((v) => !v)}
        aria-expanded={navOpen}
        aria-controls="room-nav"
        className="lg:hidden px-4 py-2.5 flex items-center gap-2 border-b border-border bg-bg-panel text-left font-mono text-xs text-text-primary"
      >
        <Menu size={14} className="text-text-secondary" />
        <span className="flex-1 truncate">{activeSection?.name ?? "Sections"}</span>
        {summary && summary.total > 0 && (
          <span className="text-[10px] text-text-dim tabular-nums">
            {summary.solved}/{summary.total} solved
          </span>
        )}
        <ChevronDown size={14} className={navOpen ? "rotate-180 transition-transform" : "transition-transform"} />
      </button>

      <div className="flex-1 flex flex-col lg:grid lg:grid-cols-[240px_1fr_280px] min-h-0">
        <aside
          id="room-nav"
          aria-label="Sections and people"
          className={`${navOpen ? "block" : "hidden"} lg:block border-b lg:border-b-0 lg:border-r border-border panel overflow-y-auto scroll-thin max-h-[70vh] lg:max-h-none`}
        >
          <SectionList
            sections={sections}
            activeId={activeSectionId}
            counts={summary?.sections}
            onSelect={selectSection}
            onAdd={() => setAddOpen(true)}
            onRemove={(s) => setRemoving(s)}
          />
          <div className="border-t border-border mt-2">
            <PresenceList me={me} members={members} onMembers={setMembers} />
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto scroll-thin bg-bg-deep/60">
          {activeSection ? (
            <QuestionColumn
              section={activeSection}
              me={me}
              members={members}
              csrfFetch={roomFetch}
              onChanged={loadSummary}
            />
          ) : (
            <div className="grid place-items-center h-full text-text-dim font-mono text-xs">
              no section selected
            </div>
          )}
        </main>

        {/* scrolls by itself, so it has to be reachable with the keyboard */}
        <aside tabIndex={0} aria-label="Activity" className="border-t lg:border-t-0 lg:border-l border-border panel overflow-y-auto scroll-thin max-h-80 lg:max-h-none">
          <ActivityFeed />
        </aside>
      </div>

      <PromptDialog
        open={addOpen}
        title="New custom section"
        label="Section name"
        placeholder="e.g. Scoreboard, Tools, Parking lot"
        maxLength={60}
        onSubmit={addSection}
        onClose={() => setAddOpen(false)}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`Delete "${removing?.name ?? ""}"?`}
        message="The questions inside it go away for everyone in the room."
        onConfirm={() => removing && removeSection(removing)}
        onClose={() => setRemoving(null)}
      />
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

function RoomHeader({
  roomCode,
  me,
  summary,
  onLogout,
  onHelp,
}: {
  roomCode: string;
  me: Me;
  summary: RoomSummary | null;
  onLogout: () => void;
  onHelp: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteLink(roomCode));
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied(null), 1500);
  }
  return (
    <header className="border-b border-border px-3 sm:px-4 py-2 flex items-center gap-2 sm:gap-3 bg-bg-deep/80 text-sm">
      <span className="hidden sm:inline font-display font-semibold text-text-primary">NCL Arena</span>
      <span className="hidden sm:inline text-text-dim">/</span>
      <button
        onClick={copy}
        className="py-1 touch:py-2.5 font-mono text-[13px] text-accent-cyan hover:underline decoration-dotted underline-offset-2"
        title="Copy invite link"
        aria-label={`Room ${roomCode}, copy invite link`}
      >
        {roomCode}
      </button>
      <button
        onClick={copy}
        className="h-7 w-7 inline-flex items-center justify-center rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-elevated"
        title="Copy invite link"
        aria-label="Copy invite link"
      >
        {copied === "yes" ? <Check size={14} className="text-accent-green" /> : <Link2 size={14} />}
      </button>
      <span role="status" className="hidden sm:inline text-xs text-accent-green">
        {copied === "yes" ? "Invite link copied" : copied === "failed" ? "Copy failed" : ""}
      </span>
      <div className="ml-auto flex items-center gap-2 sm:gap-3 min-w-0">
        {summary && summary.total > 0 && (
          <span
            className="hidden md:inline font-mono text-[11px] text-text-dim tabular-nums"
            title="solved questions and the points they're worth"
          >
            {summary.solved}/{summary.total} solved · {summary.solved_points} pts
          </span>
        )}
        <span className="status-dot" style={{ background: me.color }} aria-hidden />
        <span className="text-text-primary text-[13px] truncate max-w-[6.5rem] sm:max-w-[12rem]">
          {me.display_name}
        </span>
        <button
          onClick={onLogout}
          className="py-1 touch:py-2.5 text-text-secondary hover:text-accent-red text-[13px]"
        >
          Leave
        </button>
        <button
          type="button"
          onClick={onHelp}
          className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-elevated"
          title="Keyboard shortcuts"
          aria-label="Keyboard shortcuts"
        >
          <Keyboard size={15} />
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ["j", "Next section"],
  ["k", "Previous section"],
  ["Enter", "Submit the answer you're typing"],
  ["Esc", "Close this, or the section list on a phone"],
  ["?", "Show this list"],
];

function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
        {SHORTCUTS.map(([key, what]) => (
          <Fragment key={key}>
            <dt>
              <kbd className="inline-block min-w-[1.75rem] text-center font-mono text-[11px] px-1.5 py-0.5 rounded border border-border bg-bg-elevated text-text-primary">
                {key}
              </kbd>
            </dt>
            <dd className="text-text-secondary">{what}</dd>
          </Fragment>
        ))}
      </dl>
      <p className="text-xs text-text-dim">
        Shortcuts stay out of the way while you&apos;re typing in a field or an editor.
      </p>
    </Dialog>
  );
}
