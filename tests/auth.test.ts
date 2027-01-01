import { afterEach, describe, expect, test } from "bun:test";
import { needsRenewal, signRealtimeToken, signSession, verifySession, type SessionClaims } from "@/lib/auth/jwt";
import { colorForFingerprint, newFingerprint } from "@/lib/utils";
import { csrfOk, extractCsrfFromRequest } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/ratelimit";
import { addressBucket } from "@/lib/address";
import { generateRoomCode, isValidRoomCode } from "@/lib/room-code";
import { ROOM_CODE_ALPHABET } from "@/lib/constants";

const claims = {
  room_id: "11111111-1111-4111-8111-111111111111",
  room_code: "ABC234",
  fingerprint: "deadbeef",
  display_name: "jaden",
  color: "#00E5FF",
};

describe("session jwt", () => {
  test("round-trips the claims", async () => {
    const token = await signSession(claims);
    const back = await verifySession(token);
    expect(back).toMatchObject({ ...claims, role: "authenticated" });
  });

  test("a tampered token is rejected", async () => {
    const token = await signSession(claims);
    const [h, p, s] = token.split(".");
    const payload = JSON.parse(Buffer.from(p!, "base64url").toString());
    payload.room_id = "22222222-2222-4222-8222-222222222222";
    const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${s}`;
    expect(await verifySession(forged)).toBeNull();
    expect(await verifySession("garbage")).toBeNull();
  });

  test("is renewed after six hours of use, with the same claims", async () => {
    const session = (await verifySession(await signSession(claims)))!;
    const hour = 60 * 60 * 1000;
    expect(needsRenewal(session)).toBe(false);
    expect(needsRenewal(session, Date.now() + 5 * hour)).toBe(false);
    expect(needsRenewal(session, Date.now() + 7 * hour)).toBe(true);
    const renewed = (await verifySession(await signSession({ ...session, iat: 1 } as SessionClaims)))!;
    expect(renewed).toMatchObject(claims);
    expect(needsRenewal(renewed)).toBe(false);
  });

  test("the realtime token carries the RLS claims but is not a session", async () => {
    const session = { ...claims, role: "authenticated" } as SessionClaims;
    const token = await signRealtimeToken(session);
    const payload = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString());
    expect(payload.room_id).toBe(claims.room_id);
    expect(payload.fingerprint).toBe(claims.fingerprint);
    expect(payload.role).toBe("authenticated");
    expect(payload.scope).toBe("realtime");
    expect(payload.room_code).toBeUndefined();
    // so an api route that gets it instead of the cookie says no
    expect(await verifySession(token)).toBeNull();
  });
});

describe("csrf double-submit", () => {
  function req(header: string | null, cookie: string | null) {
    const h = new Headers();
    if (header !== null) h.set("x-csrf-token", header);
    if (cookie !== null) h.set("cookie", `other=1; ncl_csrf=${cookie}; more=2`);
    return new Request("http://localhost/api/x", { method: "POST", headers: h });
  }

  test("a cookie that can't be decoded is a wrong one, not a crash", () => {
    expect(csrfOk(req("%E0%A4%A", "%E0%A4%A"))).toBe(false);
  });

  test("header must match the cookie", () => {
    expect(csrfOk(req("abc", "abc"))).toBe(true);
    expect(csrfOk(req("abc", "xyz"))).toBe(false);
    expect(csrfOk(req(null, "abc"))).toBe(false);
    expect(csrfOk(req("abc", null))).toBe(false);
    expect(csrfOk(req("", ""))).toBe(false);
  });

  test("reads the cookie out of a crowded cookie header", () => {
    expect(extractCsrfFromRequest(req("t", "t%20v"))).toEqual({ header: "t", cookie: "t v" });
  });
});

describe("client ip behind the j4den.com proxy", () => {
  afterEach(() => {
    delete process.env.NCL_PROXY_SECRET;
  });

  function req(headers: Record<string, string>) {
    return new Request("http://localhost/api/x", { headers });
  }

  test("falls back through the usual headers", () => {
    expect(getClientIp(req({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(getClientIp(req({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(getClientIp(req({}))).toBe("0.0.0.0");
  });

  test("the proxy headers are ignored without the shared secret", () => {
    expect(
      getClientIp(req({ "x-ncl-client-ip": "9.9.9.9", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("1.2.3.4");
    process.env.NCL_PROXY_SECRET = "s3cret";
    expect(
      getClientIp(req({ "x-ncl-client-ip": "9.9.9.9", "x-ncl-proxy-secret": "wrong", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("1.2.3.4");
    expect(
      getClientIp(req({ "x-ncl-client-ip": "9.9.9.9", "x-ncl-proxy-secret": "s3cre", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("1.2.3.4");
  });

  test("the proxy headers win with the right secret", () => {
    process.env.NCL_PROXY_SECRET = "s3cret";
    expect(
      getClientIp(req({ "x-ncl-client-ip": " 9.9.9.9 ", "x-ncl-proxy-secret": "s3cret", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("9.9.9.9");
  });
});

describe("rate limit buckets", () => {
  test("one ipv6 network is one caller, however the address is written", () => {
    const home = addressBucket("2001:db8:0:12::1");
    expect(home).toBe("2001:db8:0:12::/64");
    expect(addressBucket("2001:0db8:0000:0012:ffff:1:2:3")).toBe(home);
    expect(addressBucket("2001:db8:0:13::1")).not.toBe(home);
    expect(addressBucket("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });

  test("ipv4 stays as it is", () => {
    expect(addressBucket("1.2.3.4")).toBe("1.2.3.4");
    expect(addressBucket("::ffff:1.2.3.4")).toBe("1.2.3.4");
  });
});

describe("room codes", () => {
  test("generated codes use the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(6);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[01OI]/);
    }
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[01OI]/);
  });

  test("validation", () => {
    expect(isValidRoomCode("ABC234")).toBe(true);
    expect(isValidRoomCode("abc234")).toBe(false);
    expect(isValidRoomCode("ABC23")).toBe(false);
    expect(isValidRoomCode("ABC0OI")).toBe(false);
  });
});

describe("member colours", () => {
  test("seven people in a room get seven colours", () => {
    const taken: string[] = [];
    for (let i = 0; i < 7; i++) taken.push(colorForFingerprint(newFingerprint(), taken));
    expect(new Set(taken).size).toBe(7);
  });
});
