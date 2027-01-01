import { NextResponse } from "next/server";
import { z } from "zod";
import * as Y from "yjs";
import { bad, findQuestion, requireSession } from "@/lib/api/guard";
import { getAdminSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";

// the prompt + notes editors for a question share one Y.Doc, stored in
// questions.ydoc_state. y-supabase would read/write that column straight from
// the browser over postgrest, but the browser has no room-scoped auth there
// (and shouldn't be able to write questions directly), so the editors save
// through this route instead.

const MAX_DOC_BYTES = 512 * 1024;

const MAX_TRIES = 4;

const Body = z.object({
  // base64 of Y.encodeStateAsUpdate(doc), all of it or what's new
  state: z.string().min(1),
});

// postgrest hands bytea back as a "\x..." hex string and accepts the same
function fromBytea(v: unknown): Uint8Array | null {
  if (typeof v !== "string" || !v.startsWith("\\x") || v.length <= 2) return null;
  return new Uint8Array(Buffer.from(v.slice(2), "hex"));
}

function toBytea(u: Uint8Array) {
  return "\\x" + Buffer.from(u).toString("hex");
}

// throws if the bytes aren't a yjs update
function checkUpdate(u: Uint8Array) {
  Y.applyUpdate(new Y.Doc(), u);
  return u;
}

type StoredDoc = { ydoc_state: unknown; updated_at: string };
const DOC_COLUMNS = "id, ydoc_state, updated_at";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSession(req, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const q = await findQuestion<StoredDoc>(id, auth.session.room_id, DOC_COLUMNS);
  if (!q.ok) return q.response;

  const state = fromBytea(q.question.ydoc_state);
  return NextResponse.json({ state: state ? Buffer.from(state).toString("base64") : null });
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("invalid body");

  const incoming = new Uint8Array(Buffer.from(parsed.data.state, "base64"));
  if (incoming.length > MAX_DOC_BYTES) return bad("document too large", 413);
  try {
    checkUpdate(incoming);
  } catch {
    return bad("invalid document");
  }

  // merge into what's stored rather than overwrite, and write only if nobody
  // else did in between (updated_at moves with every write). otherwise two
  // people saving at the same moment could wipe out each other's edits.
  const supabase = getAdminSupabase();
  for (let i = 0; i < MAX_TRIES; i++) {
    const q = await findQuestion<StoredDoc>(id, auth.session.room_id, DOC_COLUMNS);
    if (!q.ok) return q.response;

    // if the stored bytes aren't a valid update (old y-supabase writes
    // weren't), start over from ours
    let merged: Uint8Array;
    try {
      const existing = fromBytea(q.question.ydoc_state);
      merged = existing ? checkUpdate(Y.mergeUpdates([existing, incoming])) : incoming;
    } catch {
      merged = incoming;
    }
    if (merged.length > MAX_DOC_BYTES) return bad("document too large", 413);

    const { data: written, error } = await supabase
      .from("questions")
      .update({ ydoc_state: toBytea(merged) })
      .eq("id", id)
      .eq("updated_at", q.question.updated_at)
      .select("id");
    if (error) return bad("save failed", 500);
    if (written.length > 0) return NextResponse.json({ ok: true });
  }
  return bad("busy, try again", 503);
}
