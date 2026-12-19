import crypto from "node:crypto";
import type { ContactRow } from "./contacts";
import { q } from "./db";
import type { Representation } from "./types";
import { aiEnabled, aiFail } from "./ai";

/**
 * Who represents a player (agent / agency) and the agency's PUBLIC business contact, via the
 * OpenAI-compatible gateway with web search. Never asks for, nor keeps, personal numbers:
 * an office phone / business e-mail is kept only when it is published on the agency's own site.
 */
const SYSTEM = `You find who professionally represents a football player: his current agent and agency.
Use web search. Reliable sources: the player's Transfermarkt profile ("Player agent" / "Spielerberater"), the agency's official website, reputable press.
Reply with ONE JSON object only:
{"agent": person name or null, "agency": agency name or null, "website": agency official website URL or null,
 "officePhone": the agency's office phone ONLY if published on the agency's own website, else null,
 "businessEmail": the agency's generic business e-mail ONLY if published on the agency's own website, else null,
 "fifaLicensed": true/false/null, "asOf": "YYYY-MM" date of the most recent source, or null,
 "confidence": "high"|"medium"|"low", "sources": [URLs]}
Never give the player's own phone, e-mail, address or family details. If the player has no agent listed, set agent and agency to null.`;

export type RepProposal = Omit<Representation, "checkedAt" | "origin"> & { confidence: "high" | "medium" | "low" };

const str = (v: unknown, max = 160) => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim().slice(0, max) : null);

export async function findRepresentation(c: ContactRow): Promise<RepProposal> {
  const key = process.env.OSINT_API_KEY;
  if (!key || !aiEnabled()) throw new Error("Recherche IA désactivée.");
  const base = (process.env.OSINT_API_URL ?? "https://api.unlid.ai/v1").replace(/\/$/, "");
  const r = c.result;
  const who = [
    `Player: ${r?.matchedName ?? c.name}`,
    r?.birthDate ? `Born: ${r.birthDate}` : null,
    r?.nationality ? `Nationality: ${r.nationality}` : null,
    r?.currentClub ? `Club: ${r.currentClub}` : null,
    r?.transfermarktUrl ? `Transfermarkt: ${r.transfermarktUrl}` : null,
  ].filter(Boolean).join("\n");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 55_000);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST", signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OSINT_MODEL ?? "glm-5.3-flash-uncensored", temperature: 0.1, max_tokens: 4000,
        response_format: { type: "json_object" }, web_search: { depth: process.env.REP_DEPTH === "standard" ? "standard" : "deep", max_results: 6 },
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: who }],
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) await aiFail(res.status, d);
    const m = d?.choices?.[0]?.message ?? {};
    const text: string = (typeof m.content === "string" && m.content.trim() ? m.content : m.reasoning_content ?? "") as string;
    const s = text.indexOf("{"), e = text.lastIndexOf("}");
    if (s < 0 || e <= s) throw new Error("Réponse IA illisible.");
    const j = JSON.parse(text.slice(s, e + 1)) as Record<string, unknown>;
    const website = str(j.website, 200);
    const okSite = website && /^https?:\/\//.test(website) ? website : null;
    const phone = str(j.officePhone, 40);
    const email = str(j.businessEmail, 120);
    return {
      agent: str(j.agent),
      agency: str(j.agency),
      website: okSite,
      // business contacts only make sense with the agency's own site as the source
      officePhone: okSite && phone && /^[+\d][\d\s().-]{6,}$/.test(phone) ? phone : null,
      businessEmail: okSite && email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
      fifaLicensed: typeof j.fifaLicensed === "boolean" ? j.fifaLicensed : null,
      asOf: str(j.asOf, 10),
      confidence: j.confidence === "high" || j.confidence === "medium" ? j.confidence : "low",
      sources: Array.isArray(j.sources) ? j.sources.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 5) : [],
    };
  } finally {
    clearTimeout(t);
  }
}

/** Auto-apply only when backed by Transfermarkt (or the agency site, when high) and recent (≤ 18 months). */
export function isReliable(p: RepProposal, now = new Date()): boolean {
  if (p.confidence === "low" || !(p.agent || p.agency)) return false;
  const tm = p.sources.some((u) => /transfermarkt\./i.test(u));
  const site = p.sources.some((u) => p.website && u.startsWith(p.website.replace(/\/$/, "")));
  // high: Transfermarkt or the agency site; medium: only with Transfermarkt as a source
  if (!(p.confidence === "high" ? tm || site : tm)) return false;
  if (!p.asOf) return false;
  const t = new Date(p.asOf.length === 7 ? `${p.asOf}-01` : p.asOf).getTime();
  return Number.isFinite(t) && now.getTime() - t <= 548 * 86400_000;
}

/** Players to look up: identified players without a representative checked in the last 90 days (manual entries are kept). */
export async function pickPlayers(limit: number): Promise<ContactRow[]> {
  return q<ContactRow>(
    `SELECT * FROM rc_contacts
     WHERE result->>'category' = 'tm_profile' AND result->>'profile' = 'player'
       AND (representation IS NULL OR representation->>'origin' = 'web')
       AND (rep_checked_at IS NULL OR rep_checked_at < now() - interval '90 days')
     ORDER BY rep_checked_at NULLS FIRST, created_at LIMIT $1`,
    [limit],
  );
}

/** Look up one player: reliable → saved directly; plausible → admin queue; nothing → just marked as checked. */
export async function processRepresentation(c: ContactRow): Promise<"applied" | "queued" | "none" | "error"> {
  try {
    const p = await findRepresentation(c);
    if (isReliable(p)) {
      const { confidence: _c, ...rest } = p;
      await q("UPDATE rc_contacts SET representation = $2, rep_checked_at = now() WHERE id = $1", [c.id, JSON.stringify({ ...rest, origin: "web", checkedAt: new Date().toISOString() })]);
      // Keep a trace in the feedback history (applied automatically: reliable, recent source).
      await q("INSERT INTO rc_suggestions (id, contact_id, source, kind, value, status, resolved_at, auto) VALUES ($1,$2,'ia','agent',$3,'approved',now(),true)", [crypto.randomUUID(), c.id, JSON.stringify(p)]).catch(() => undefined);
      return "applied";
    }
    await q("UPDATE rc_contacts SET rep_checked_at = now() WHERE id = $1", [c.id]);
    if (p.confidence !== "low" && (p.agent || p.agency)) {
      await q("INSERT INTO rc_suggestions (id, contact_id, source, kind, value) VALUES ($1,$2,'ia','agent',$3) ON CONFLICT DO NOTHING", [crypto.randomUUID(), c.id, JSON.stringify(p)]);
      return "queued";
    }
    return "none";
  } catch {
    return "error";
  }
}
