import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireSession, bad } from "@/lib/api/guard";
import { JWT_COOKIE, JWT_COOKIE_OPTIONS, needsRenewal, signRealtimeToken, signSession } from "@/lib/auth/jwt";
import { getAdminSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";

const Body = z.object({
  section_id: z.string().uuid().nullable(),
  renew: z.boolean().optional(), // this tab's realtime token is getting old
});

// heartbeat + last viewed section. called every ~15s from the room page.
export async function POST(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("invalid body");

  const supabase = getAdminSupabase();
  const { data: mine, error } = await supabase
    .from("room_members")
    .update({
      last_seen_at: new Date().toISOString(),
      last_section_id: parsed.data.section_id,
    })
    .eq("room_id", auth.session.room_id)
    .eq("user_fingerprint", auth.session.fingerprint)
    .select("id");
  if (error) return bad("presence failed", 500);

  // someone who left has no row any more and gets no new session either
  if (mine.length > 0 && (parsed.data.renew || needsRenewal(auth.session))) {
    (await cookies()).set({ name: JWT_COOKIE, value: await signSession(auth.session), ...JWT_COOKIE_OPTIONS });
    return NextResponse.json({ ok: true, token: await signRealtimeToken(auth.session) });
  }
  return NextResponse.json({ ok: true });
}

export async function GET(req: Request) {
  const auth = await requireSession(req, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const supabase = getAdminSupabase();
  const { data, error } = await supabase
    .from("room_members")
    .select("id, user_fingerprint, display_name, color, last_section_id, last_seen_at")
    .eq("room_id", auth.session.room_id)
    .order("joined_at", { ascending: true });
  if (error) return bad("fetch failed", 500);
  return NextResponse.json({ members: data ?? [] });
}
