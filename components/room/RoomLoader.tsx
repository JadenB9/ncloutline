"use client";

import { useEffect, useState } from "react";
import { RoomShell, type Me, type Section } from "@/components/room/RoomShell";
import { apiPath, HOME } from "@/lib/api-path";
import { isRoomCode, UNREACHABLE_MSG } from "@/lib/constants";

type Room = { me: Me; sections: Section[] };
type State = { room?: Room; problem?: string };

function codeInAddress() {
  return (/\/room\/([^/]+)/.exec(window.location.pathname)?.[1] ?? "").toUpperCase();
}

export function RoomLoader() {
  const [{ room, problem }, setState] = useState<State>({});
  const [code, setCode] = useState("");

  useEffect(() => {
    const code = codeInAddress();
    setCode(code);
    async function load(): Promise<State | null> {
      const res = await fetch(apiPath("/api/room")).catch(() => null);
      if (!res || res.status >= 502) return { problem: UNREACHABLE_MSG };
      if (!res.ok) return { problem: "Couldn't load this room. Please try again." };
      const room = (await res.json()) as Room | null; // null: in no room at all
      if (room?.me.room_code === code) return { room };
      // not in this room (yet). the address of a room is what people copy and
      // send around, so the join form gets the code from it, like from an
      // invite link.
      window.location.replace(isRoomCode(code) ? `${HOME}?code=${code}` : HOME);
      return null;
    }
    load()
      .catch(() => ({ problem: UNREACHABLE_MSG }))
      .then((state) => state && setState(state));
  }, []);

  if (room) return <RoomShell me={room.me} initialSections={room.sections} />;

  return (
    <main className="min-h-screen grid place-items-center px-6">
      {problem ? (
        <div role="alert" className="panel shadow-soft p-6 max-w-md w-full space-y-4">
          <h1 className="font-display text-lg font-semibold text-text-primary">
            Room {isRoomCode(code) ? code : ""} is unavailable
          </h1>
          <p className="text-sm leading-relaxed text-text-secondary">{problem}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex-1 h-10 inline-flex items-center justify-center rounded-sm bg-fill text-fill-ink text-sm font-semibold hover:bg-fill-hover"
            >
              Try again
            </button>
            <a
              href={HOME}
              className="flex-1 h-10 inline-flex items-center justify-center rounded-md border border-border text-sm text-text-primary hover:bg-bg-elevated"
            >
              Back to start
            </a>
          </div>
        </div>
      ) : (
        // only shows when it takes a moment
        <div role="status">
          <h1 className="text-sm text-text-dim animate-rise-in" style={{ animationDelay: "400ms" }}>
            Loading the room…
          </h1>
        </div>
      )}
    </main>
  );
}
