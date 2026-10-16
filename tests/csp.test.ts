import { describe, expect, test } from "bun:test";
import { buildCsp } from "@/middleware";

function directives(csp: string) {
  return Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d]));
}

describe("content security policy", () => {
  test("production", () => {
    const d = directives(buildCsp({ supabaseUrl: "https://abc.supabase.co", dev: false }));
    expect(d["default-src"]).toBe("default-src 'self'");
    expect(d["script-src"]).toBe("script-src 'self' 'unsafe-inline'");
    expect(d["script-src"]).not.toContain("unsafe-eval");
    expect(d["connect-src"]).toBe("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
    expect(d["object-src"]).toBe("object-src 'none'");
    expect(d["frame-ancestors"]).toContain("https://j4den.com");
    expect(d["base-uri"]).toBe("base-uri 'self'");
    expect(d["form-action"]).toBe("form-action 'self'");
  });

  test("dev allows eval for hmr", () => {
    const d = directives(buildCsp({ supabaseUrl: "http://127.0.0.1:54329", dev: true }));
    expect(d["script-src"]).toBe("script-src 'self' 'unsafe-eval' 'unsafe-inline'");
    expect(d["connect-src"]).toBe("connect-src 'self' http://127.0.0.1:54329 ws://127.0.0.1:54329");
  });

  test("no supabase url leaves connect-src at self", () => {
    const d = directives(buildCsp({ supabaseUrl: undefined, dev: false }));
    expect(d["connect-src"]).toBe("connect-src 'self'");
    expect(buildCsp({ supabaseUrl: "not a url", dev: false })).not.toContain("undefined");
  });
});
