// starter checklists for the team notes, one per NCL category. inserted into
// the shared notes editor when it's empty, so a fresh question starts with
// the usual first moves instead of a blank box. plain html that tiptap's
// starter kit understands: paragraphs, bullet lists, inline code.

export type NotesTemplate = { title: string; html: string };

function list(items: string[]) {
  return `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
}

export const NOTES_TEMPLATES: Record<string, NotesTemplate> = {
  osint: {
    title: "OSINT checklist",
    html: list([
      "Pin down what is actually being asked: a person, a place, a domain, a photo",
      "Reverse image search (Google, Yandex, TinEye) and <code>exiftool</code> for metadata",
      "Usernames: sherlock / whatsmyname, then cross-check the profiles",
      "Domains: <code>whois</code>, crt.sh, <code>dig</code>, Wayback Machine",
      "Geolocation: signage, plates, sun angle, street view",
      "Keep the source URL next to every finding",
    ]),
  },
  crypto: {
    title: "Crypto checklist",
    html: list([
      "Identify the scheme: charset, length, <code>=</code> padding, structure",
      "Quick ones first: base64/32/hex, rot13 and Caesar, Vigenère, Atbash, Morse",
      "CyberChef magic / dcode.fr for the unknowns",
      "Hashes: <code>hashid</code>, then hashcat or john",
      "RSA: small e, shared primes, factordb, RsaCtfTool",
      "Look for a key hidden in the prompt or the file name",
    ]),
  },
  password: {
    title: "Password cracking checklist",
    html: list([
      "Identify the hash: <code>hashid -m</code> or the hashcat example list",
      "<code>hashcat -m &lt;mode&gt; hashes.txt rockyou.txt</code>",
      "Rules: <code>-r best66.rule</code> (best64 before hashcat 7), then OneRuleToRuleThemAll",
      "Pattern in the prompt → mask attack <code>-a 3 ?u?l?l?l?d?d</code>",
      "Themed wordlist with cewl or crunch",
      "<code>--show</code> to collect what cracked",
    ]),
  },
  log: {
    title: "Log analysis checklist",
    html: list([
      "Peek first: <code>head</code>, <code>wc -l</code>, work out the format and timestamps",
      "<code>cut -d' ' -f1 | sort | uniq -c | sort -rn</code> for top talkers",
      "Narrow with <code>grep -i</code>, <code>awk</code>, a time window",
      "Top IPs, user agents, status codes, paths",
      "The anomaly: 4xx/5xx bursts, scanner paths, odd UA, off-hours logins",
      "Answer with the exact string from the log",
    ]),
  },
  network: {
    title: "Traffic analysis checklist",
    html: list([
      "Wireshark: Protocol Hierarchy, Conversations, Endpoints",
      "Follow streams; filters like <code>http.request</code>, <code>dns</code>, <code>ftp-data</code>",
      "File → Export Objects (HTTP / SMB / FTP)",
      "<code>tshark -r file.pcap -Y '...' -T fields -e ...</code> for bulk extraction",
      "Cleartext creds: FTP, Telnet, HTTP Basic, POP3",
      "Odd ports, beaconing intervals, long DNS subdomains",
    ]),
  },
  forensics: {
    title: "Forensics checklist",
    html: list([
      "<code>file</code>, <code>strings -n 8</code>, <code>exiftool</code>, <code>binwalk -e</code>, <code>foremost</code>",
      "Hex dump the header; fix a broken magic number",
      "Stego: steghide, zsteg, stegsolve, LSB, appended data after EOF",
      "Memory: <code>vol -f mem.raw windows.pslist</code>, <code>filescan</code>",
      "Timeline: MFT, registry, browser history, recent docs",
      "Hash the evidence before touching it",
    ]),
  },
  recon: {
    title: "Recon checklist",
    html: list([
      "<code>nmap -sC -sV -p- -oA scan &lt;host&gt;</code>, then UDP top ports",
      "Web: <code>whatweb</code>, <code>nikto</code>, <code>gobuster dir</code> with a good wordlist",
      "Banner grab: <code>nc -nv &lt;host&gt; &lt;port&gt;</code>",
      "DNS: <code>dig txt domain</code>, then mx and ns, zone transfer <code>dig axfr @ns domain</code>, dnsrecon",
      "robots.txt, .git/, sitemap.xml",
      "Write down every version string for CVE lookup",
    ]),
  },
  web: {
    title: "Web exploitation checklist",
    html: list([
      "Map it through Burp/ZAP: pages, forms, params, cookies, headers",
      "View source and the JS bundles for hidden endpoints and comments",
      "SQLi: <code>' OR 1=1--</code>, then <code>sqlmap -u &lt;url&gt; --batch</code>",
      "XSS: <code>&lt;img src=x onerror=alert(1)&gt;</code>",
      "IDOR: change ids; JWT: alg none, weak secret, jwt.io",
      "Path traversal, SSTI <code>{{7*7}}</code>, command injection <code>; id</code>",
    ]),
  },
  enum: {
    title: "Enumeration & exploitation checklist",
    html: list([
      "Version → <code>searchsploit &lt;service&gt; &lt;version&gt;</code>",
      "Binaries: <code>file</code>, <code>strings</code>, <code>ltrace</code>, Ghidra",
      "Script the repetitive part (python / bash)",
      "Privesc: <code>sudo -l</code>, SUID <code>find / -perm -4000</code>, linpeas",
      "Keep every working payload here",
    ]),
  },
  wireless: {
    title: "Wireless checklist",
    html: list([
      "<code>aircrack-ng file.cap</code> lists networks and handshakes",
      "WPA2: <code>aircrack-ng -w rockyou.txt -b &lt;bssid&gt; file.cap</code>",
      "Or hashcat <code>-m 22000</code> after <code>hcxpcapngtool</code>",
      "Deauth frames: <code>wlan.fc.type_subtype == 0x0c</code>",
      "MAC vendor lookup on the OUI",
      "Hidden SSIDs show up in probe responses",
    ]),
  },
};

export function templateFor(categoryKey: string | null | undefined): NotesTemplate | null {
  if (!categoryKey) return null;
  return NOTES_TEMPLATES[categoryKey] ?? null;
}
