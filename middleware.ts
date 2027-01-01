import { NextRequest, NextResponse } from "next/server";
import { COOKIE_PATH, CSRF_COOKIE } from "@/lib/auth/cookies";

// edge middleware. sets strict security headers and seeds the CSRF cookie.
// supabase realtime URL must be in connect-src or the websocket is blocked.

export function buildCsp(opts: { supabaseUrl?: string; dev: boolean }) {
  let supabaseOrigin = "";
  try {
    supabaseOrigin = new URL(opts.supabaseUrl ?? "").origin;
  } catch {
    // no supabase configured: connect-src stays 'self'
  }
  const supabaseWs = supabaseOrigin.replace(/^http/, "ws");

  const directives = [
    "default-src 'self'",
    // next.js needs unsafe-inline for small style injection. unsafe-eval only in dev for HMR.
    `script-src 'self' ${opts.dev ? "'unsafe-eval' " : ""}'unsafe-inline'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${supabaseOrigin} ${supabaseWs}`.trim(),
    "frame-ancestors 'self' https://j4den.com https://*.j4den.com",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ];
  return directives.join("; ");
}

const CSP = buildCsp({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  dev: process.env.NODE_ENV === "development",
});

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function middleware(req: NextRequest) {
  const res = NextResponse.next();

  res.headers.set("Content-Security-Policy", CSP);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // served inside the j4den.com frame via reverse proxy, so DENY would break
  // the integration. SAMEORIGIN is already implied by frame-ancestors above.
  res.headers.set("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  // only over https (vercel, and j4den.com through the proxy), never for a
  // local `next start`
  if (req.nextUrl.protocol === "https:") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000");
  }

  // answers of the api are about one person in one room
  if (req.nextUrl.pathname.startsWith("/api/")) {
    res.headers.set("Cache-Control", "private, no-store");
  }

  // seed the CSRF cookie if missing so client JS can echo it on writes
  const existing = req.cookies.get(CSRF_COOKIE);
  if (!existing) {
    res.cookies.set({
      name: CSRF_COOKIE,
      value: randomToken(),
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: COOKIE_PATH,
      maxAge: 60 * 60 * 24,
    });
  }

  return res;
}

export const config = {
  // with a basePath the catch-all below only matches /NCLtest/..., not the bare
  // /NCLtest landing page, which then went out with no CSP or csrf cookie.
  // "/" is special-cased by next to match the base path itself.
  matcher: ["/", "/((?!_next/static|_next/image|favicon.ico).*)"],
};
