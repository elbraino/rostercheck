/** Name normalisation and fuzzy matching. Pure functions, shared by client and server. */

const PARTICLES = new Set(["de", "da", "do", "dos", "das", "del", "della", "di", "van", "von", "der", "den", "le", "la", "el", "al", "ben", "bin", "ibn", "y", "e"]);

export function normalizeName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[øØ]/g, "o")
    .replace(/[łŁ]/g, "l")
    .replace(/[æÆ]/g, "ae")
    .toLowerCase()
    .replace(/['’`´]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(input: string): string[] {
  return normalizeName(input).split(" ").filter(Boolean);
}

/** Significant tokens: drop particles and 1-letter initials. */
export function coreTokens(input: string): string[] {
  const t = tokens(input).filter((x) => x.length > 1 && !PARTICLES.has(x));
  return t.length ? t : tokens(input);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function tokenSim(a: string, b: string): number {
  if (a === b) return 1;
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

/**
 * Similarity in [0,1] between a contact name and a candidate name (label or alias).
 * Every core token of the shorter name must find a close token in the longer one.
 * One shared token is weak evidence; a long alias swallowing a short name is penalised.
 */
export function nameSimilarity(contact: string, candidate: string): number {
  const a = coreTokens(contact);
  const b = coreTokens(candidate);
  if (!a.length || !b.length) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let total = 0;
  for (const t of short) {
    let best = 0;
    for (const u of long) best = Math.max(best, tokenSim(t, u));
    if (best < 0.8) return best * 0.5;
    total += best;
  }
  if (short.length === 1) return total * 0.7;
  let score = (total / short.length) * (0.9 + (0.1 * short.length) / long.length);
  if (long.length - short.length > 1) score *= 0.85;
  return score;
}

/** Best search term for providers that search on one token (API-Football needs >= 4 chars). */
export function searchTerm(name: string): string | null {
  const t = coreTokens(name);
  if (!t.length) return null;
  const last = t[t.length - 1];
  if (last.length >= 4) return last;
  const longest = [...t].sort((x, y) => y.length - x.length)[0];
  return longest.length >= 4 ? longest : null;
}

export function cacheKey(name: string, birthYear?: number | null): string {
  return `${coreTokens(name).sort().join(" ")}|${birthYear ?? ""}`;
}
