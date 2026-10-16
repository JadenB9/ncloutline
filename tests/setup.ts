import { mock } from "bun:test";

// lib/env.ts validates these when it's imported. fixed values, never the
// real project, so a test can't reach the live database by accident.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54329";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-long-enough-for-hs256-signing";
delete process.env.NCL_PROXY_SECRET;

// the "server-only" package throws anywhere that isn't a react server
// bundle, which includes a test runner
mock.module("server-only", () => ({}));
