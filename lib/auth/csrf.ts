import { CSRF_COOKIE } from "@/lib/auth/cookies";

export const CSRF_HEADER = "x-csrf-token";

// double-submit cookie pattern: cookie value must match the x-csrf-token
// header on every non-GET request. middleware sets the cookie, client JS reads
// it from document.cookie and echoes it in the header on fetch.

// a cookie that doesn't decode is a wrong one, not a server error
function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function extractCsrfFromRequest(req: Request): { header: string | null; cookie: string | null } {
  const header = req.headers.get(CSRF_HEADER);
  const cookieHeader = req.headers.get("cookie") ?? "";
  const match = cookieHeader.split(";").map((p) => p.trim()).find((p) => p.startsWith(`${CSRF_COOKIE}=`));
  return { header, cookie: match ? decode(match.slice(CSRF_COOKIE.length + 1)) : null };
}

export function csrfOk(req: Request) {
  const { header, cookie } = extractCsrfFromRequest(req);
  return Boolean(header && cookie && header === cookie);
}
