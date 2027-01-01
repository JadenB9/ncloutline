import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { signRealtimeToken } from "@/lib/auth/jwt";
import { setRoomToken } from "@/lib/supabase/client";
import { connectRoom, onBack, onRows, type RowChange } from "@/lib/live";
import { createMock } from "./e2e/mock-supabase.mjs";

// the browser's live feed against the mock realtime server, which checks the
// token on every change like row level security does. an update of supabase-js
// once made the client send the public key instead, and nobody's screen moved
// any more, without a single error anywhere.

const ours = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const mock = createMock({ secret: process.env.SUPABASE_JWT_SECRET });

const until = async (what: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!what() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  return what();
};
const section = (id: string, room_id: string) => ({ id, room_id, name: id, order_index: 1, is_custom: true });

describe("live feed of a room", () => {
  const seen: RowChange[] = [];
  let backs = 0;
  let leave = () => {};

  beforeAll(async () => {
    await mock.listen(Number(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).port));
    setRoomToken(
      await signRealtimeToken({
        room_id: ours, room_code: "ABC234", fingerprint: "f", display_name: "ana", color: "#00E5FF", role: "authenticated",
      })
    );
    onRows("sections", (c) => seen.push(c));
    onBack(() => {
      backs += 1;
    });
    leave = connectRoom(ours);
    await until(() => mock.realtime.topics().some((t) => t.length === 1));
    await new Promise((r) => setTimeout(r, 100));
  });
  afterAll(async () => {
    leave();
    await mock.close();
  });

  test("brings what teammates add, and nothing of another room", async () => {
    mock.realtime.change("INSERT", "sections", section("theirs", other));
    mock.realtime.change("INSERT", "sections", section("new", ours));
    expect(await until(() => seen.length > 0)).toBe(true);
    expect(seen.map((c) => (c.type === "DELETE" ? c.id : c.row.id))).toEqual(["new"]);
  });

  test("brings deletes, which carry nothing but an id", async () => {
    seen.length = 0;
    mock.realtime.change("DELETE", "sections", section("new", ours));
    expect(await until(() => seen.length > 0)).toBe(true);
    expect(seen).toEqual([{ type: "DELETE", id: "new" }]);
  });

  test("never sends the notes along with a question", async () => {
    const rows: RowChange[] = [];
    const off = onRows("questions", (c) => rows.push(c));
    mock.tables.sections.push(section("s", ours));
    mock.realtime.change("UPDATE", "questions", { id: "q", section_id: "s", status: "solved", ydoc_state: "\\x00" });
    expect(await until(() => rows.length > 0)).toBe(true);
    expect(rows[0]).toEqual({ type: "UPDATE", row: { id: "q", section_id: "s", status: "solved" } });
    off();
  });

  test("says so when the connection was gone for a while", async () => {
    expect(backs).toBe(0);
    mock.realtime.setDown(true);
    await new Promise((r) => setTimeout(r, 200));
    mock.realtime.setDown(false);
    expect(await until(() => backs === 1, 15000)).toBe(true);
  }, 20000);
});
