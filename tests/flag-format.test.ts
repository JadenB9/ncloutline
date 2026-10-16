import { describe, expect, test } from "bun:test";
import { checkFlagFormat, NCL_FLAG_RE } from "@/lib/flag-format";

describe("checkFlagFormat", () => {
  test("a proper flag is ok", () => {
    expect(checkFlagFormat("SKY-ABCD-1234")).toEqual({ kind: "ok" });
    expect(checkFlagFormat("  SKY-ZZZZ-0000  ")).toEqual({ kind: "ok" });
    expect(NCL_FLAG_RE.test("SKY-ABCD-1234")).toBe(true);
  });

  test("answers that aren't flags are left alone", () => {
    for (const v of ["", "   ", "admin", "10.0.0.5", "skyline", "skynet42", "d41d8cd98f00b204e9800998ecf8427e", "password123", "flag{wh4t_a_w0rld}"]) {
      expect(checkFlagFormat(v)).toEqual({ kind: "none" });
    }
  });

  test("lowercase", () => {
    const r = checkFlagFormat("sky-abcd-1234");
    expect(r.kind).toBe("fix");
    if (r.kind !== "fix") return;
    expect(r.suggestion).toBe("SKY-ABCD-1234");
    expect(r.hint).toMatch(/uppercase/);
  });

  test("text around the flag", () => {
    for (const v of ["flag: SKY-ABCD-1234", "Flag{SKY-ABCD-1234}", "SKY-ABCD-1234.", "the flag is SKY-ABCD-1234"]) {
      const r = checkFlagFormat(v);
      expect(r.kind).toBe("fix");
      if (r.kind !== "fix") return;
      expect(r.suggestion).toBe("SKY-ABCD-1234");
      expect(r.hint).toMatch(/Only the SKY/);
    }
  });

  test("wrong separators", () => {
    for (const v of ["SKY_ABCD_1234", "SKY ABCD 1234", "SKYABCD1234", "SKY.ABCD.1234"]) {
      const r = checkFlagFormat(v);
      expect(r.kind).toBe("fix");
      if (r.kind !== "fix") return;
      expect(r.suggestion).toBe("SKY-ABCD-1234");
      expect(r.hint).toMatch(/dashes/);
    }
  });

  test("lookalike characters in the wrong block", () => {
    const a = checkFlagFormat("SKY-ABCD-12O4");
    expect(a.kind).toBe("fix");
    if (a.kind === "fix") {
      expect(a.suggestion).toBe("SKY-ABCD-1204");
      expect(a.hint).toMatch(/0 vs O/);
    }
    const b = checkFlagFormat("SKY-ABC0-1234");
    expect(b.kind).toBe("fix");
    if (b.kind === "fix") expect(b.suggestion).toBe("SKY-ABCO-1234");
    const c = checkFlagFormat("SKY-ABCD-l234");
    expect(c.kind).toBe("fix");
    if (c.kind === "fix") expect(c.suggestion).toBe("SKY-ABCD-1234");
  });

  test("looks like a flag but the blocks are the wrong size", () => {
    for (const v of ["SKY-ABC-1234", "SKY-ABCD-123", "SKY-", "SKY-ABCDE-12345"]) {
      const r = checkFlagFormat(v);
      expect(r.kind).toBe("fix");
      if (r.kind === "fix") expect(r.suggestion).toBeNull();
    }
  });

  test("a block that can't be repaired gets a hint and no suggestion", () => {
    const r = checkFlagFormat("SKY-AB7D-1234");
    expect(r.kind).toBe("fix");
    if (r.kind === "fix") {
      expect(r.suggestion).toBeNull();
      expect(r.hint).toMatch(/four letters/);
    }
  });

  test("a suggestion always passes the strict check", () => {
    for (const v of ["sky abcd 12o4", "FLAG: sky_abcd_1234", "SKY-ABCD-1234 "]) {
      const r = checkFlagFormat(v);
      if (r.kind === "fix" && r.suggestion) expect(NCL_FLAG_RE.test(r.suggestion)).toBe(true);
    }
  });
});
