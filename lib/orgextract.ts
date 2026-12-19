import { q } from "./db";
import { extractJson } from "./enrich";
import { aiEnabled, aiFail } from "./ai";

/** Club / function read by the AI from the phone-book label only (no web search). */
export type OrgAi = { club: string | null; country: string | null; fn: string | null; agency: string | null; at: string };

const SYSTEM = `You read football phone-book labels (often German, French, Arabic transliteration, Turkish or Spanish shorthand).
For each contact, extract ONLY what the label states:
- club: the football club the person works at, as its usual international name (e.g. "Juventus", "Al-Ahly SC", "Sivasspor", "Umeå FC", "ES Sétif"). null if the label names only a country, a league, a federation, an agency, or nothing.
- country: country of that club or of the person's activity, in French (e.g. "Arabie saoudite", "Suède"). null if not stated.
- fn: the function in French, short (e.g. "Président", "Directeur sportif", "Entraîneur", "Scout", "Agent", "CEO", "Team manager"). null if not stated.
- agency: for agents/intermediaries, the agency name if stated, else null.
Never guess from your own knowledge of the person. Return JSON: {"items":[{"id":"…","club":…,"country":…,"fn":…,"agency":…}]} with one item per input id.`;

/** One batch: contacts with a label and no club known yet. */
export async function extractOrgs(limit = 30): Promise<{ checked: number; withClub: number }> {
  const key = process.env.OSINT_API_KEY;
  if (!key || !aiEnabled()) return { checked: 0, withClub: 0 };
  const rows = await q<{ id: string; name: string; label: string; club: string | null }>(
    `SELECT id, name, label, club FROM rc_contacts
     WHERE org_ai IS NULL AND label IS NOT NULL AND length(label) > length(name) + 2
       AND NOT (result->>'category' = 'tm_profile' AND result->>'profile' IN ('player','coach') AND result->>'currentClub' IS NOT NULL)
     ORDER BY CASE role WHEN 'director' THEN 0 WHEN 'coach' THEN 1 WHEN 'scout' THEN 2 WHEN 'staff' THEN 3 WHEN 'club' THEN 4 WHEN 'agent' THEN 6 ELSE 5 END, created_at
     LIMIT $1`,
    [Math.min(limit, 40)],
  );
  if (!rows.length) return { checked: 0, withClub: 0 };
  const base = (process.env.OSINT_API_URL ?? "https://api.unlid.ai/v1").replace(/\/$/, "");
  const input = rows.map((r) => ({ id: r.id.slice(0, 8), name: r.name, label: r.label.slice(0, 220), bookClubField: r.club }));
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(55_000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OSINT_MODEL ?? "glm-5.3-flash-uncensored",
      temperature: 0,
      max_tokens: 4000,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: JSON.stringify(input) }],
    }),
  });
  const d = await res.json().catch(() => null);
  if (!res.ok) await aiFail(res.status, d);
  const msg = d?.choices?.[0]?.message ?? {};
  const text = String((typeof msg.content === "string" && msg.content.trim() ? msg.content : msg.reasoning_content ?? "") || "");
  const j = extractJson(text) as { items?: Array<Record<string, unknown>> };
  const s = (v: unknown, n = 80) => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim().slice(0, n) : null);
  const byId = new Map((j.items ?? []).map((x) => [String(x.id ?? ""), x]));
  const at = new Date().toISOString();
  let withClub = 0;
  for (const r of rows) {
    const x = byId.get(r.id.slice(0, 8));
    if (!x) continue; // not answered: retried next batch
    const o: OrgAi = { club: s(x.club), country: s(x.country, 40), fn: s(x.fn, 40), agency: s(x.agency), at };
    if (o.club) withClub++;
    await q("UPDATE rc_contacts SET org_ai = $2 WHERE id = $1", [r.id, JSON.stringify(o)]);
  }
  return { checked: rows.length, withClub };
}
