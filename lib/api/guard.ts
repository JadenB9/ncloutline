import { cookies } from "next/headers";
import { JWT_COOKIE, verifySession, type SessionClaims } from "@/lib/auth/jwt";
import { csrfOk } from "@/lib/auth/csrf";
import { NextResponse } from "next/server";
import { z } from "zod";
import { BACKEND_ASLEEP_MSG } from "@/lib/constants";
import { getAdminSupabase } from "@/lib/supabase/server";

// returns the session or a 401 response. also enforces CSRF on writes.
export async function requireSession(req: Request, opts?: { requireCsrf?: boolean }):
  Promise<{ ok: true; session: SessionClaims; token: string } | { ok: false; response: Response }> {
  if (opts?.requireCsrf !== false) {
    if (!csrfOk(req)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "bad csrf" }, { status: 403 }),
      };
    }
  }
  const token = (await cookies()).get(JWT_COOKIE)?.value;
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: "unauthenticated" }, { status: 401 }) };
  }
  const session = await verifySession(token);
  if (!session) {
    return { ok: false, response: NextResponse.json({ error: "bad session" }, { status: 401 }) };
  }
  return { ok: true, session, token };
}

// no control or invisible characters, which could fake somebody else's name.
// some joined emoji have one in the middle.
export const DisplayName = z.string().trim().min(1).max(32).regex(/^[^\p{C}]+$/u);

export function badNameResponse(error: z.ZodError) {
  if (!error.issues.some((i) => i.path[0] === "display_name")) return null;
  return bad("That name can't be used. Try letters, numbers or a simple emoji, up to 32.");
}

export function bad(msg: string, status = 400) {
  return NextResponse.json({ error: msg }, { status });
}

// supabase-js reports network failures (paused project, DNS miss, timeout) as
// status 0 instead of throwing, and an unhealthy project answers with a 5xx
// from its gateway. either way the database isn't there.
export function dbUnreachable(res: { status: number }) {
  return res.status === 0 || res.status >= 502;
}

export function backendAsleep() {
  return NextResponse.json({ error: BACKEND_ASLEEP_MSG, code: "backend_asleep" }, { status: 503 });
}

// a question of the caller's own room. a database that doesn't answer is not
// "no such question": the editor would take that for a deleted one and stop
// saving the notes.
export async function findQuestion<T extends object = object>(id: unknown, roomId: string, columns = "id"):
  Promise<{ ok: true; question: T } | { ok: false; response: Response }> {
  const notFound = { ok: false as const, response: bad("not found", 404) };
  if (!z.string().uuid().safeParse(id).success) return notFound;
  const { data, error, status } = await getAdminSupabase()
    .from("questions")
    .select(`${columns}, sections!inner(room_id)`)
    .eq("id", id as string)
    .maybeSingle();
  if (error) {
    return { ok: false, response: dbUnreachable({ status }) ? backendAsleep() : bad("lookup failed", 500) };
  }
  const question = data as unknown as (T & { sections: { room_id: string } }) | null;
  if (!question || question.sections.room_id !== roomId) return notFound;
  return { ok: true, question };
}
