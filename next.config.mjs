import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

// where the app lives on j4den.com
const basePath = "/NCLtest";

// the rooms are kept by a worker in the j4den repo: `npx wrangler dev --port 8788`
// in workers/multiplayer
const rooms = process.env.ROOMS_URL || "http://127.0.0.1:8788";

/** @returns {import('next').NextConfig} */
export default function config(phase) {
  const dev = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    reactStrictMode: true,
    basePath,
    env: { NEXT_PUBLIC_BASE_PATH: basePath },
    // `next build` writes plain files to out/, and the site serves those. what
    // the site does with the other two kinds of address, the dev server does
    // here (scripts/serve.mjs does it for the built files).
    ...(dev
      ? {
          rewrites: async () => [
            { source: "/api/:path*", destination: `${rooms}/ncl/:path*` },
            { source: "/room/:code", destination: "/room" },
          ],
        }
      : { output: "export", generateBuildId: () => "ncl" }),
  };
}
