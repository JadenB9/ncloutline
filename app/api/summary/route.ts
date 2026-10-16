import { NextResponse } from "next/server";
import { requireSession, bad } from "@/lib/api/guard";
import { getAdminSupabase } from "@/lib/supabase/server";
import { summarize, type QuestionRow } from "@/lib/summary";

export const runtime = "nodejs";

// solved / total and points per section for the whole room, for the sidebar
// counts and the header tally. read-only, so nothing changes in the schema.
export async function GET(req: Request) {
  const auth = await requireSession(req, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const supabase = getAdminSupabase();
  const { data, error } = await supabase
    .from("questions")
    .select("section_id, status, points, sections!inner(room_id)")
    .eq("sections.room_id", auth.session.room_id);
  if (error) return bad("fetch failed", 500);

  return NextResponse.json(summarize((data ?? []) as unknown as QuestionRow[]));
}
