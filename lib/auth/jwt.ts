import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { env } from "@/lib/env";
import { COOKIE_PATH, CSRF_COOKIE, JWT_COOKIE } from "@/lib/auth/cookies";

// re-export for server-side callers that used to import these from jwt.ts
export { CSRF_COOKIE, JWT_COOKIE };

// jwt must be signed with Supabase's JWT secret so auth.jwt() in RLS policies
// can read our custom claims (room_id, fingerprint, display_name).

const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET);
const ALG = "HS256";
const TWENTY_FOUR_HOURS = 60 * 60 * 24;

export type SessionClaims = {
  room_id: string;
  room_code: string;
  fingerprint: string;
  display_name: string;
  color: string;
  // role is required for supabase auth.role() to not reject. 'authenticated'
  // is what the Supabase Auth service would normally stamp.
  role: "authenticated";
  iat?: number;
};

const RENEW_AFTER = 60 * 60 * 6;

// a game runs over a whole weekend, and a fixed 24 hours threw people out in
// the middle of it (and back in as somebody new). the room page's heartbeat
// swaps a session older than six hours for a fresh one, so 24 hours count from
// when the room was last open.
export function needsRenewal(session: SessionClaims, now = Date.now()) {
  return now / 1000 - (session.iat ?? 0) > RENEW_AFTER;
}

export async function signSession(claims: Omit<SessionClaims, "role" | "iat">) {
  return new SignJWT({
    room_id: claims.room_id,
    room_code: claims.room_code,
    fingerprint: claims.fingerprint,
    display_name: claims.display_name,
    color: claims.color,
    role: "authenticated",
  })
    .setProtectedHeader({ alg: ALG })
    .setIssuedAt()
    .setExpirationTime("24h")
    .setSubject(claims.fingerprint)
    .sign(secret);
}

// the room page hands the browser a token for the realtime socket, and that
// token ends up in the page's javascript. it used to be the session cookie
// itself, so a script that got hold of it could call every write route. this
// one carries the same claims (RLS reads room_id and fingerprint off it) plus
// scope=realtime, which verifySession refuses, so it can only ever subscribe.
export async function signRealtimeToken(session: SessionClaims) {
  return new SignJWT({
    room_id: session.room_id,
    fingerprint: session.fingerprint,
    display_name: session.display_name,
    color: session.color,
    role: "authenticated",
    scope: "realtime",
  })
    .setProtectedHeader({ alg: ALG })
    .setIssuedAt()
    .setExpirationTime("24h")
    .setSubject(session.fingerprint)
    .sign(secret);
}

export async function verifySession(token: string): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: [ALG] });
    // a realtime token is not a session
    if (payload.scope !== undefined) return null;
    return payload as unknown as SessionClaims;
  } catch {
    return null;
  }
}

export const JWT_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: COOKIE_PATH,
  maxAge: TWENTY_FOUR_HOURS,
};
