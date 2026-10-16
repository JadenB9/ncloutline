// per-section and room-wide counts for the sidebar and the header: how many
// questions, how many solved, and the points those solved ones are worth.

export type QuestionRow = { section_id: string; status: string; points: number | null };

export type SectionCount = { total: number; solved: number; solved_points: number };

export type RoomSummary = {
  sections: Record<string, SectionCount>;
  total: number;
  solved: number;
  solved_points: number;
};

export function summarize(rows: QuestionRow[]): RoomSummary {
  const sections: Record<string, SectionCount> = {};
  let total = 0;
  let solved = 0;
  let solvedPoints = 0;
  for (const row of rows) {
    const s = (sections[row.section_id] ??= { total: 0, solved: 0, solved_points: 0 });
    s.total += 1;
    total += 1;
    if (row.status === "solved") {
      const pts = Math.max(0, row.points ?? 0);
      s.solved += 1;
      s.solved_points += pts;
      solved += 1;
      solvedPoints += pts;
    }
  }
  return { sections, total, solved, solved_points: solvedPoints };
}
