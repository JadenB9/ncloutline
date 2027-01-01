"use client";

import { useEffect } from "react";
import { onBack, onRows } from "@/lib/live";
import { relTime } from "@/lib/utils";
import type { Me } from "@/components/room/RoomShell";
import { apiPath } from "@/lib/api-path";

export type Member = {
  id: string;
  user_fingerprint: string;
  display_name: string;
  color: string;
  last_section_id: string | null;
  last_seen_at: string | null;
};

export function PresenceList({
  me,
  members,
  onMembers,
}: {
  me: Me;
  members: Member[];
  onMembers: (members: Member[]) => void;
}) {
  useEffect(() => {
    let stopped = false;
    async function load() {
      const res = await fetch(apiPath("/api/presence")).catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { members: Member[] };
      if (!stopped) onMembers(data.members);
    }
    load();
    // who's online comes from here. nobody looks at it in a hidden tab.
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 10_000);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);

    // someone joining or leaving shows at once. the heartbeats are updates of
    // the same rows, four a minute from everyone, and can wait for the poll.
    const offRows = onRows("room_members", (change) => {
      if (change.type !== "UPDATE") load();
    });
    const offBack = onBack(load);

    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      offRows();
      offBack();
    };
  }, [onMembers]);

  return (
    <div className="py-2">
      <div className="px-3 py-1 text-[10px] uppercase tracking-wider font-mono text-text-dim">
        presence ({members.length})
      </div>
      <ul className="px-2 pb-2 space-y-0.5">
        {members.map((m) => {
          const isMe = m.user_fingerprint === me.fingerprint;
          const seen = m.last_seen_at ? new Date(m.last_seen_at) : null;
          const online = seen ? Date.now() - seen.getTime() < 30_000 : false;
          return (
            <li
              key={m.user_fingerprint}
              className="px-1.5 py-1 flex items-center gap-2 font-mono text-xs"
              title={seen ? relTime(seen) : undefined}
            >
              <span
                className="status-dot"
                style={{ background: online ? m.color : "var(--c-idle)" }}
                role="img"
                aria-label={online ? "online" : "idle"}
              />
              <span className={isMe ? "text-accent-cyan" : "text-text-primary"}>
                {m.display_name}
              </span>
              {isMe && <span className="text-text-dim">(you)</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
