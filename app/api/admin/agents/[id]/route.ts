import { type NextRequest } from "next/server";
import { newAgentToken, planOf } from "@/lib/access";
import type { ContactRow } from "@/lib/contacts";
import { TERMS_VERSION } from "@/lib/terms";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const [agent] = await q<{ id: string; name: string; email: string | null; token: string; quota_extra: number; full_until: Date | null; team: boolean; trusted: boolean; hide_agents: boolean; show_news: boolean; terms_version: string | null; terms_accepted_at: Date | null; created_at: Date; last_view_at: Date | null }>("SELECT * FROM rc_agents WHERE id = $1", [id]);
  if (!agent) return jsonError("Introuvable.", 404);
  const [{ pub, all, unlocked, agents }] = await q<{ pub: number; all: number; unlocked: number; agents: number }>(
    "SELECT COUNT(*) FILTER (WHERE NOT private)::int AS pub, COUNT(*)::int AS all, COUNT(*) FILTER (WHERE NOT private AND (COALESCE(role, '') = 'agent' OR COALESCE(enrichment->>'role', '') = 'agent'))::int AS agents, (SELECT COUNT(*)::int FROM rc_unlocks WHERE agent_id = $1) AS unlocked FROM rc_contacts", [id]);
  const contacts = req.nextUrl.searchParams.get("contacts") === "1"
    ? await q<ContactRow>(`SELECT c.*, EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $1 AND u.contact_id = c.id) AS unlocked FROM rc_contacts c ORDER BY c.created_at, c.name`, [id])
    : [];
  const codes = await q("SELECT id, code_hint, kind, quota, days, label, revoked, redeemed_at, created_at FROM rc_codes WHERE agent_id = $1 OR redeemed_by = $1 ORDER BY created_at DESC", [id]);
  return ok({
    agent: { id: agent.id, name: agent.name, email: agent.email, token: agent.token, quotaExtra: agent.quota_extra, fullUntil: agent.full_until, team: agent.team, trusted: agent.trusted, hideAgents: agent.hide_agents, showNews: agent.show_news, termsAcceptedAt: agent.terms_version === TERMS_VERSION ? agent.terms_accepted_at : null, lastViewAt: agent.last_view_at, unlocked },
    catalog: { total: all, team: all - pub, agents },
    plan: planOf(agent, agent.team ? all : pub),
    contacts: contacts.map((c) => ({ id: c.id, name: c.name, label: c.label, role: c.role, phones: c.phones, emails: c.emails, birthYear: c.birth_year, club: c.club, nationality: c.nationality, pinWikidata: c.pin_wikidata, pinAf: c.pin_af, result: c.result, classifiedAt: c.classified_at, lastError: c.last_error, unlocked: c.unlocked, private: c.private, enrichment: c.enrichment })),
    codes,
  });
}

/** Rename, change e-mail, rotate the private link, or adjust access manually. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ name?: string; email?: string | null; rotateToken?: boolean; quotaExtra?: number; fullUntil?: string | null; team?: boolean; trusted?: boolean; hideAgents?: boolean; resetTerms?: boolean; showNews?: boolean }>(req);
  if (!b) return jsonError("Requête invalide.", 400);
  const sets: string[] = [];
  const vals: unknown[] = [id];
  const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (typeof b.name === "string" && b.name.trim()) add("name", b.name.trim().slice(0, 120));
  if (b.email !== undefined) add("email", b.email ? String(b.email).slice(0, 200) : null);
  if (b.rotateToken) add("token", newAgentToken());
  if (b.quotaExtra !== undefined) {
    const n = Number(b.quotaExtra);
    if (!Number.isInteger(n) || n < 0) return jsonError("Pack invalide.", 400);
    add("quota_extra", n);
  }
  if (b.fullUntil !== undefined) {
    const d = b.fullUntil ? new Date(b.fullUntil) : null;
    if (d && isNaN(d.getTime())) return jsonError("Date invalide.", 400);
    add("full_until", d);
  }
  if (typeof b.team === "boolean") add("team", b.team);
  if (typeof b.trusted === "boolean") add("trusted", b.trusted);
  if (typeof b.hideAgents === "boolean") add("hide_agents", b.hideAgents);
  if (b.resetTerms === true) add("terms_version", null);
  if (typeof b.showNews === "boolean") add("show_news", b.showNews);
  if (!sets.length) return jsonError("Rien à modifier.", 400);
  const rows = await q(`UPDATE rc_agents SET ${sets.join(", ")} WHERE id = $1 RETURNING id`, vals);
  return rows.length ? ok({ ok: true }) : jsonError("Introuvable.", 404);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const rows = await q("DELETE FROM rc_agents WHERE id = $1 RETURNING id", [id]);
  return rows.length ? ok({ ok: true }) : jsonError("Introuvable.", 404);
}
