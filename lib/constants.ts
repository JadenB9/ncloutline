// shown whenever supabase can't be reached. the free-tier project auto-pauses
// after a week of no traffic, which is the usual reason.
export const BACKEND_ASLEEP_MSG =
  "The NCL Arena database is asleep right now (free-tier projects pause when idle). Please try again later.";

// far more than a season needs. it keeps one room from filling the database.
export const MAX_SECTIONS = 50;
export const MAX_QUESTIONS = 400;

// what the browser gets of a question. ydoc_state, the notes, can be half a
// megabyte and has a route of its own.
export const QUESTION_COLUMNS =
  "id, section_id, difficulty, flag, points, status, order_index, updated_at, claimed_by, solved_at";

// unambiguous alphabet: no 0/O or 1/I, to avoid typos when dictating room codes
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;

// user cursor colors. picked to contrast well against the dark UI.
export const USER_COLORS = [
  "#00E5FF", // cyan
  "#00FF88", // green
  "#FFB800", // amber
  "#FF3355", // red
  "#B388FF", // lavender (dim, used sparingly)
  "#FF7A45", // orange
  "#7DFFB7", // mint
  "#FFD166", // sand
];

export type DifficultyTier = "easy" | "medium" | "hard";
export const DIFFICULTIES: DifficultyTier[] = ["easy", "medium", "hard"];

export const DIFFICULTY_LABEL: Record<DifficultyTier, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

// the sections a new room starts with: the nine NCL categories, and wireless.
// keyed so we can detect them vs custom sections
// and so the UI can attach a line-art icon to each.
export type NclCategory = {
  key: string;
  name: string;
  icon: string; // lucide-react icon name
  blurb: string;
};

export const NCL_CATEGORIES: NclCategory[] = [
  {
    key: "osint",
    name: "Open Source Intelligence",
    icon: "Globe",
    blurb:
      "Pull signals from public sources: social graphs, metadata, image geolocation, WHOIS, leaked records.",
  },
  {
    key: "crypto",
    name: "Cryptography",
    icon: "KeyRound",
    blurb:
      "Classic and modern ciphers, hash cracking, RSA side math, frequency analysis, stego payloads.",
  },
  {
    key: "password",
    name: "Password Cracking",
    icon: "Unlock",
    blurb:
      "Hashcat and John rulesets, wordlist strategy, rainbow tables, pattern spraying on dumps.",
  },
  {
    key: "log",
    name: "Log Analysis",
    icon: "ScrollText",
    blurb:
      "Apache/nginx access logs, auth logs, SIEM extracts. Correlate timestamps, user agents, anomalies.",
  },
  {
    key: "network",
    name: "Network Traffic Analysis",
    icon: "Network",
    blurb:
      "PCAP forensics in Wireshark / tshark: follow streams, carve files, decode protocols, spot C2.",
  },
  {
    key: "forensics",
    name: "Forensics",
    icon: "Fingerprint",
    blurb:
      "Disk images, memory dumps, file carving, steganography, deleted artifact recovery.",
  },
  {
    key: "recon",
    name: "Scanning & Reconnaissance",
    icon: "Radar",
    blurb:
      "Nmap, masscan, banner grabbing, passive DNS, cert transparency, asset discovery.",
  },
  {
    key: "web",
    name: "Web Application Exploitation",
    icon: "Code2",
    blurb:
      "XSS, SQLi, SSRF, IDOR, prototype pollution, JWT attacks, file upload chains.",
  },
  {
    key: "enum",
    name: "Enumeration & Exploitation",
    icon: "Terminal",
    blurb:
      "Service fingerprinting, CVE matching, privilege escalation paths, payload crafting.",
  },
  {
    key: "wireless",
    name: "Wireless Access Exploitation",
    icon: "Wifi",
    blurb:
      "WPA2/WPA3 handshakes, PMKID, rogue AP, deauth, 802.11 packet analysis.",
  },
];

export const CATEGORY_BY_KEY: Record<string, NclCategory> = Object.fromEntries(
  NCL_CATEGORIES.map((c) => [c.key, c])
);

export const STATUS_LABEL = {
  not_started: "Not Started",
  in_progress: "In Progress",
  solved: "Solved",
} as const;

// css variables from globals.css, so these follow the light/dark theme
export const STATUS_COLOR = {
  not_started: "var(--c-neutral)",
  in_progress: "var(--c-amber)",
  solved: "var(--c-green)",
} as const;

export type QuestionStatus = keyof typeof STATUS_LABEL;

export const DIFFICULTY_COLOR: Record<DifficultyTier, string> = {
  easy: "var(--c-green)",
  medium: "var(--c-amber)",
  hard: "var(--c-red)",
};

// confidence bar color stops
export function confidenceColor(pct: number) {
  if (pct < 33) return "var(--c-red)";
  if (pct < 66) return "var(--c-amber)";
  return "var(--c-green)";
}
