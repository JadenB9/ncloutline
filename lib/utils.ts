import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { USER_COLORS } from "@/lib/constants";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// a colour picked by the fingerprint, or the next one nobody in the room has.
// eight colours for at most seven people, so there's always one left.
export function colorForFingerprint(fp: string, taken: string[] = []) {
  let h = 0;
  for (let i = 0; i < fp.length; i++) h = (h * 31 + fp.charCodeAt(i)) >>> 0;
  const from = h % USER_COLORS.length;
  const order = [...USER_COLORS.slice(from), ...USER_COLORS.slice(0, from)];
  return order.find((c) => !taken.includes(c)) ?? order[0]!;
}

export function newFingerprint() {
  // 16 bytes of random expressed as a base36-ish string
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// style for an element with the .user-ink class, which renders a member's
// colour as text and tones it down on the light theme (see globals.css)
export function userInk(color: string | null | undefined): React.CSSProperties | undefined {
  if (!color) return undefined;
  return { "--user-color": color } as React.CSSProperties;
}

export function relTime(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 5) return "just now";
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
