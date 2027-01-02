// the app lives at j4den.com/NCLtest, next to the rest of the site. links and
// requests we write ourselves need that prefix, next only adds it to its own.
const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const HOME = BASE || "/";

export function apiPath(path: string): string {
  return `${BASE}${path}`;
}

// every write goes through here. the server takes them from our own pages
// only: it looks at the Origin header, which the browser sets by itself.
export async function send(url: string, init: RequestInit = {}) {
  const res = await fetch(apiPath(url), {
    ...init,
    headers: init.body ? { "content-type": "application/json" } : undefined,
  });
  // read to the end here, because not everybody looks at the answer, and the
  // browser keeps a request open until somebody has
  return new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers });
}

// shareable link to the landing page with the join code filled in
export function inviteLink(code: string): string {
  return `${window.location.origin}${HOME}?code=${code}`;
}
