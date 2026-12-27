// what a rate limit counts as one caller. an ipv6 connection gets a whole /64, so
// counting full addresses let one machine take a fresh one for every attempt.
export function addressBucket(ip: string): string {
  const addr = ip.trim().toLowerCase().split("%")[0]!;
  const v4 = addr.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1]!;
  if (!addr.includes(":")) return addr;
  const [head = "", tail] = addr.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
