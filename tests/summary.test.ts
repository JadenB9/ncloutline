import { describe, expect, test } from "bun:test";
import { summarize } from "@/lib/summary";

describe("summarize", () => {
  test("empty room", () => {
    expect(summarize([])).toEqual({ sections: {}, total: 0, solved: 0, solved_points: 0 });
  });

  test("counts per section and the solved points", () => {
    const s = summarize([
      { section_id: "a", status: "solved", points: 100 },
      { section_id: "a", status: "in_progress", points: 250 },
      { section_id: "a", status: "not_started", points: 0 },
      { section_id: "b", status: "solved", points: 300 },
      { section_id: "b", status: "solved", points: null },
    ]);
    expect(s.sections.a).toEqual({ total: 3, solved: 1, solved_points: 100 });
    expect(s.sections.b).toEqual({ total: 2, solved: 2, solved_points: 300 });
    expect(s.total).toBe(5);
    expect(s.solved).toBe(3);
    expect(s.solved_points).toBe(400);
  });

  test("negative points don't take anything away", () => {
    expect(summarize([{ section_id: "a", status: "solved", points: -50 }]).solved_points).toBe(0);
  });
});
