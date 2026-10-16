import { describe, expect, test } from "bun:test";
import { NOTES_TEMPLATES, templateFor } from "@/lib/templates";
import { NCL_CATEGORIES } from "@/lib/constants";

// only what tiptap's starter kit renders; anything else would be dropped
// on insert, or worse
const ALLOWED_TAGS = new Set(["ul", "li", "p", "code", "strong", "em"]);

describe("notes templates", () => {
  test("every NCL category has one", () => {
    for (const c of NCL_CATEGORIES) {
      expect(templateFor(c.key)).not.toBeNull();
      expect(templateFor(c.key)?.title.length).toBeGreaterThan(3);
    }
  });

  test("custom sections and unknown keys get nothing", () => {
    expect(templateFor(null)).toBeNull();
    expect(templateFor(undefined)).toBeNull();
    expect(templateFor("nope")).toBeNull();
  });

  test("each checklist has a few items and only simple tags", () => {
    for (const [key, t] of Object.entries(NOTES_TEMPLATES)) {
      const items = t.html.match(/<li>/g)?.length ?? 0;
      expect(items, key).toBeGreaterThanOrEqual(4);
      // bare tags only: no attributes, so no href/onerror anywhere
      const tags = Array.from(t.html.matchAll(/<[^>]*>/g), (m) => m[0]);
      for (const tag of tags) {
        const m = /^<(\/?)([a-z]+)>$/.exec(tag);
        expect(m, `${key} has ${tag}`).not.toBeNull();
        expect(ALLOWED_TAGS.has(m![2]!), `${key} uses ${tag}`).toBe(true);
      }
      // tags are balanced
      const opens = tags.filter((t) => !t.startsWith("</")).length;
      const closes = tags.length - opens;
      expect(opens, key).toBe(closes);
    }
  });

  test("angle brackets inside commands are escaped", () => {
    expect(NOTES_TEMPLATES.recon!.html).toContain("&lt;host&gt;");
    expect(NOTES_TEMPLATES.recon!.html).not.toContain("<host>");
  });
});
