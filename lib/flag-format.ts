// NCL flags look like SKY-ABCD-1234: "SKY-", four capital letters, a dash,
// four digits. a lot of answers in a game aren't flags at all (an IP, a
// username, a hash), so this only speaks up when the value is clearly meant
// to be one, and then points at the usual slip: lowercase, a stray "flag:"
// prefix, underscores for dashes, or an O where a 0 should be.

export const NCL_FLAG_RE = /^SKY-[A-Z]{4}-[0-9]{4}$/;

export type FlagCheck =
  | { kind: "none" }
  | { kind: "ok" }
  | { kind: "fix"; hint: string; suggestion: string | null };

// "sky", four alphanumerics, four alphanumerics, with anything or nothing
// between the blocks
const LOOSE_RE = /sky[\s_.-]*([a-z0-9]{4})[\s_.-]*([a-z0-9]{4})/i;

// the middle block is letters, so a digit there is a lookalike for one
const LETTER_FIX: Record<string, string> = { "0": "O", "1": "I", "5": "S", "8": "B" };
// and the last block is digits
const DIGIT_FIX: Record<string, string> = { O: "0", I: "1", L: "1", S: "5", B: "8" };

function fixBlock(block: string, map: Record<string, string>) {
  return block
    .toUpperCase()
    .split("")
    .map((c) => map[c] ?? c)
    .join("");
}

export function checkFlagFormat(raw: string): FlagCheck {
  const value = raw.trim();
  if (!value) return { kind: "none" };
  if (NCL_FLAG_RE.test(value)) return { kind: "ok" };

  const m = LOOSE_RE.exec(value);
  if (!m) {
    // starts like a flag but the blocks aren't the right size
    if (/^sky\b/i.test(value) || /^sky[-_]/i.test(value)) {
      return { kind: "fix", hint: "NCL flags look like SKY-ABCD-1234", suggestion: null };
    }
    return { kind: "none" };
  }

  const letters = fixBlock(m[1]!, LETTER_FIX);
  const digits = fixBlock(m[2]!, DIGIT_FIX);
  const suggestion = `SKY-${letters}-${digits}`;
  if (!NCL_FLAG_RE.test(suggestion)) {
    return {
      kind: "fix",
      hint: "The middle block is four letters and the last is four digits",
      suggestion: null,
    };
  }

  const upper = value.toUpperCase();
  const bare = (s: string) => s.replace(/[\s_.-]/g, "");
  let hint: string;
  if (upper === suggestion) {
    hint = "NCL flags are uppercase";
  } else if (m[0].length !== value.length) {
    hint = "Only the SKY-… part is the flag";
  } else if (bare(upper) === bare(suggestion)) {
    hint = "NCL flags use dashes";
  } else {
    hint = "Letters in the middle block, digits in the last (0 vs O, 1 vs I)";
  }
  return { kind: "fix", hint, suggestion };
}
