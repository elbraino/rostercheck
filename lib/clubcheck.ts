import crypto from "node:crypto";
import type { ContactRow } from "./contacts";
import { q } from "./db";
import type { ContactResult } from "./types";
import { aiEnabled, aiFail } from "./ai";

/**
 * Current-club check for players by web search (Transfermarkt, club / league sites, recent press).
 * Stored on the contact and re-applied after every re-classification, only while AI is on (AI_ENABLED=1)
 * and only for players API-Football did not match: API-Football always keeps priority.
 */
export type ClubCheck = {
  status: "club" | "free" | "retired";
  club: string | null;
  onLoanFrom: string | null;
  since: string | null;
  confidence: "high" | "medium" | "low";
  sources: string[];
  checkedAt: string;
};

const fmtMonth = (s: string | null) => {
  if (!s) return null;
  const d = new Date((s.length === 7 ? `${s}-01` : s) + "T00:00:00Z");
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) : s;
};

/** Only answers backed by the player's Transfermarkt page are trusted. */
export const tmBacked = (cc: Pick<ClubCheck, "sources" | "confidence">) => cc.confidence !== "low" && cc.sources.some((u) => /^https?:\/\/(www\.)?transfermarkt\.[a-z.]+\/.+\/(profil|transfers|leistungsdaten)\/spieler\/\d+/i.test(u));

export function applyClubCheck(r: ContactResult, cc: ClubCheck | null, ai = aiEnabled()): ContactResult {
  // AI answers proved stale (clubs from before the player's last transfer): ignored while AI is off,
  // and never above API-Football when it matched the player.
  if (!ai || r.sources?.includes("api-football")) return r;
  if (!cc || !tmBacked(cc) || !["player", "ex_player", "unknown"].includes(r.profile ?? "")) return r;
  const day = new Date(cc.checkedAt).toLocaleDateString("fr-FR");
  if (cc.status === "retired") return { ...r, profile: "ex_player", currentClub: null, since: null, statusText: `Retraité (vérifié le ${day})`, sources: [...(r.sources ?? []), "web"] };
  if (cc.status === "free") return { ...r, currentClub: null, since: null, statusText: `Libre, sans club${cc.since ? ` depuis ${fmtMonth(cc.since)}` : ""} (vérifié le ${day})`, sources: [...(r.sources ?? []), "web"] };
  if (!cc.club) return r;
  return {
    ...r,
    currentClub: cc.club,
    clubCountry: cc.club === r.currentClub ? r.clubCountry ?? null : null,
    league: cc.club === r.currentClub ? r.league ?? null : null,
    since: cc.since ? cc.since.slice(0, 4) : null,
    profile: "player",
    statusText: `Joueur – ${cc.club}${cc.onLoanFrom ? ` (prêt de ${cc.onLoanFrom})` : ""}`,
    sources: [...(r.sources ?? []).filter((s) => s !== "web"), "web"],
    note: `Club vérifié sur Transfermarkt le ${day}.`,
  };
}

const SYSTEM = (today: string) => `Today is ${today}. Find the CURRENT club of a professional football player, as of today,
from his Transfermarkt profile ("Current club" / "Aktueller Verein", contract and loan fields). Use web search to open it.
Put the exact Transfermarkt profile URL first in "sources". If you could not read his Transfermarkt profile, set confidence to "low".
Watch for loans (current club = club he is loaned to), free agents (no club) and retirements.
Reply with ONE JSON object only:
{"status":"club"|"free"|"retired","club": current club name or null,"onLoanFrom": parent club if on loan else null,
 "since":"YYYY-MM" when he joined the current club (or became free) or null,"confidence":"high"|"medium"|"low","sources":[URLs]}`;

export async function checkClub(c: ContactRow): Promise<Omit<ClubCheck, "checkedAt">> {
  const key = process.env.OSINT_API_KEY;
  if (!key || !aiEnabled()) throw new Error("Recherche IA désactivée.");
  const base = (process.env.OSINT_API_URL ?? "https://api.unlid.ai/v1").replace(/\/$/, "");
  const r = c.result;
  const user = [
    `Player: ${r?.matchedName ?? c.name}`,
    r?.birthDate ? `Born: ${r.birthDate}` : null,
    r?.nationality ? `Nationality: ${r.nationality}` : null,
    r?.position ? `Position: ${r.position}` : null,
    r?.currentClub ? `Last known club (may be outdated): ${r.currentClub}` : null,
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
        response_format: { type: "json_object" }, web_search: { depth: "standard", max_results: 6 },
        messages: [{ role: "system", content: SYSTEM(new Date().toISOString().slice(0, 10)) }, { role: "user", content: user }],
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) await aiFail(res.status, d);
    const m = d?.choices?.[0]?.message ?? {};
    const text: string = (typeof m.content === "string" && m.content.trim() ? m.content : m.reasoning_content ?? "") as string;
    const s = text.indexOf("{"), e = text.lastIndexOf("}");
    if (s < 0 || e <= s) throw new Error("Réponse IA illisible.");
    const j = JSON.parse(text.slice(s, e + 1)) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim().slice(0, 80) : null);
    const status = j.status === "free" || j.status === "retired" ? j.status : "club";
    return {
      status,
      club: status === "club" ? str(j.club) : null,
      onLoanFrom: status === "club" ? str(j.onLoanFrom) : null,
      since: typeof j.since === "string" && /^\d{4}(-\d{2})?/.test(j.since) ? j.since.slice(0, 7) : null,
      confidence: j.confidence === "high" || j.confidence === "medium" ? j.confidence : "low",
      sources: Array.isArray(j.sources) ? j.sources.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 5) : [],
    };
  } finally {
    clearTimeout(t);
  }
}

/** Check one player and update its displayed status straight away. */
export async function runClubCheck(c: ContactRow): Promise<{ name: string; before: string | null; after: string | null; confidence: string } | { name: string; error: string }> {
  try {
    const p = await checkClub(c);
    const cc: ClubCheck = { ...p, checkedAt: new Date().toISOString() };
    const before = c.result?.statusText ?? null;
    const next = c.result ? applyClubCheck(c.result, cc) : null;
    await q("UPDATE rc_contacts SET club_check = $2, result = COALESCE($3::jsonb, result) WHERE id = $1", [c.id, JSON.stringify(cc), next ? JSON.stringify(next) : null]);
    if (next?.statusText && next.statusText !== before)
      await q("INSERT INTO rc_suggestions (id, contact_id, source, kind, value, status, resolved_at, auto) VALUES ($1,$2,'ia','club',$3,'approved',now(),true)", [crypto.randomUUID(), c.id, `${next.statusText}${before ? ` (avant : ${before})` : ""}`]).catch(() => undefined);
    return { name: c.name, before, after: next?.statusText ?? null, confidence: p.confidence };
  } catch (e) {
    return { name: c.name, error: e instanceof Error ? e.message : String(e) };
  }
}
