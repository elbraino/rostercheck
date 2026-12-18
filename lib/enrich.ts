import type { ContactRow } from "./contacts";
import { aiFail } from "./ai";

/**
 * Identity enrichment through an OpenAI-compatible LLM gateway with web search (e.g. unlid.ai).
 * Sends only the name, phone-book label and known club: never phone numbers or e-mails.
 * Returns a proposal the admin reviews; nothing is written here.
 */
export type EnrichProposal = {
  matchedName: string | null;
  role: "player" | "coach" | "director" | "scout" | "agent" | "staff" | "other" | null;
  currentClub: string | null;
  birthYear: number | null;
  transfermarktUrl: string | null;
  confidence: "high" | "medium" | "low";
  notes: string | null;
  sources: string[];
};

export function enrichConfigured(): boolean {
  return Boolean(process.env.OSINT_API_KEY);
}

const SYSTEM = `You identify people in professional football (players, coaches, sporting directors, scouts, agents) from a contact-book entry.
Use web search. Prefer Transfermarkt, club websites, league sites and reputable press.
Reply with ONE JSON object only, no prose, with keys:
matchedName (full name), role (player|coach|director|scout|agent|staff|other|null), currentClub (club or agency today, null if unknown),
birthYear (number|null), transfermarktUrl (the person's own transfermarkt profile URL, or null), confidence (high|medium|low),
notes (one short sentence: why this person, or what is ambiguous), sources (array of URLs you used).
Never include phone numbers, e-mail addresses, home addresses or family details. If several people match, pick none (confidence low) and explain in notes.`;

export function extractJson(text: string): unknown {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("Réponse IA illisible.");
  return JSON.parse(text.slice(s, e + 1));
}

const str = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export async function enrichContact(c: ContactRow): Promise<EnrichProposal> {
  const key = process.env.OSINT_API_KEY;
  if (!key) throw new Error("OSINT_API_KEY non configurée sur Railway.");
  const base = (process.env.OSINT_API_URL ?? "https://api.unlid.ai/v1").replace(/\/$/, "");
  const model = process.env.OSINT_MODEL ?? "glm-5.3-flash-uncensored";
  const user = [
    `Contact name: ${c.name}`,
    c.label && c.label !== c.name ? `Phone-book label (may contain club, role or country): ${c.label}` : null,
    c.club ? `Known club hint: ${c.club}` : null,
    c.birth_year ? `Birth year: ${c.birth_year}` : null,
    c.role && c.role !== "unknown" ? `Role guessed from the label: ${c.role}` : null,
    c.result?.matchedName ? `Current automatic match (may be wrong): ${c.result.matchedName}${c.result.statusText ? ` – ${c.result.statusText}` : ""}` : null,
  ].filter(Boolean).join("\n");

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 55_000);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 4000,
        response_format: { type: "json_object" },
        web_search: { depth: process.env.OSINT_SEARCH_DEPTH === "deep" ? "deep" : "standard", max_results: 5 },
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) await aiFail(res.status, d);
    const msg = d?.choices?.[0]?.message ?? {};
    const text: string = (typeof msg.content === "string" && msg.content.trim() ? msg.content : msg.reasoning_content ?? msg.reasoning ?? "") as string;
    let j: Record<string, unknown>;
    try { j = extractJson(text) as Record<string, unknown>; }
    catch { throw new Error(`Réponse IA illisible : ${JSON.stringify(text || d).slice(0, 400)}`); }
    const tm = str(j.transfermarktUrl, 300);
    const roles = ["player", "coach", "director", "scout", "agent", "staff", "other"] as const;
    const by = Number(j.birthYear);
    return {
      matchedName: str(j.matchedName, 120),
      role: roles.includes(j.role as (typeof roles)[number]) ? (j.role as EnrichProposal["role"]) : null,
      currentClub: str(j.currentClub, 80),
      birthYear: Number.isInteger(by) && by > 1940 && by < 2015 ? by : null,
      transfermarktUrl: tm && /^https:\/\/www\.transfermarkt\.[a-z.]+\//.test(tm) ? tm : null,
      confidence: j.confidence === "high" || j.confidence === "medium" ? j.confidence : "low",
      notes: str(j.notes, 300),
      sources: Array.isArray(j.sources) ? j.sources.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 5) : [],
    };
  } finally {
    clearTimeout(t);
  }
}
