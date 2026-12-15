/** Phone and e-mail normalisation for contacts imported from phones and spreadsheets. */
export function cleanPhones(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v.slice(0, 20)) {
    if (typeof x !== "string") continue;
    let p = x.trim().replace(/[^\d+]/g, "");
    if (p.startsWith("00")) p = "+" + p.slice(2);
    const digits = p.replace(/\D/g, "");
    if (digits.length < 6 || digits.length > 15) continue; // drops merged/garbled numbers
    if (!out.some((o) => o.replace(/\D/g, "").endsWith(digits.slice(-9)))) out.push(p);
  }
  return out.slice(0, 10);
}

export function cleanEmails(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out = v.filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]{1,64}@[^@\s]+\.[a-z]{2,}$/.test(x) && x.length <= 200);
  return [...new Set(out)].slice(0, 10);
}

