import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal } from "@/lib/devices";
import { logEvent } from "@/lib/events";
import { notifyAdmin } from "@/lib/mail";
import { resolveSuggestion } from "@/lib/suggestions";
import { isUuid, jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** An agent proposes a correction (name, club or free note) on a contact they can see. Admin approves. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ contactId?: string; items?: Array<{ kind?: string; value?: string }> }>(req);
  const items = (b?.items ?? []).filter((i) => ["name", "club", "note", "agent"].includes(i.kind ?? "") && typeof i.value === "string" && i.value.trim().length >= 2).slice(0, 3);
  if (!b?.contactId || !isUuid(b.contactId) || !items.length) return jsonError("Requête invalide.", 400);
  const [agent] = await q<{ id: string; full: boolean; team: boolean; trusted: boolean }>("SELECT id, COALESCE(full_until > now(), false) AS full, team, trusted FROM rc_agents WHERE token = $1", [token]);
  if (!agent) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, agent.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
  const recent = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_suggestions WHERE agent_id = $1 AND created_at > now() - interval '1 hour'", [agent.id]);
  if ((recent[0]?.n ?? 0) >= 60) return jsonError("Trop de propositions. Réessayez plus tard.", 429);
  const [c] = await q<{ id: string; name: string; shown: string | null; club: string | null }>(
    `SELECT c.id, c.name, c.result->>'statusText' AS shown, c.result->>'currentClub' AS club FROM rc_contacts c WHERE c.id = $1 AND NOT ((COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent') AND EXISTS (SELECT 1 FROM rc_agents ha WHERE ha.id = $2 AND (ha.hide_agents OR NOT (ha.team OR COALESCE(ha.full_until > now(), false))))) AND ($4::boolean OR (NOT c.private AND ($3::boolean OR EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $2 AND u.contact_id = c.id))))`,
    [b.contactId, agent.id, agent.full, agent.team],
  );
  if (!c) return jsonError("Introuvable.", 404);
  for (const i of items) {
    const sid = crypto.randomUUID();
    // What the card showed when the user wrote in, so the admin sees "shown → proposed".
    const before = i.kind === "club" ? c.shown ?? c.club : i.kind === "name" ? c.name : null;
    const ins = await q("INSERT INTO rc_suggestions (id, contact_id, agent_id, source, kind, value, before) VALUES ($1,$2,$3,'agent',$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",
      [sid, c.id, agent.id, i.kind, i.value!.trim().slice(0, i.kind === "note" || i.kind === "agent" ? 500 : 120), before]);
    // Trusted users (e.g. the owner): changes apply at once, notes stay in the queue for reading.
    if (agent.trusted && ins.length && i.kind !== "note") { await resolveSuggestion(sid, "approve"); await q("UPDATE rc_suggestions SET auto = true WHERE id = $1", [sid]); }
  }
  await logEvent(req, agent.id, "suggest", c.id, items.map((i) => `${i.kind}: ${i.value}`).join(" | "));
  if (!agent.trusted) await notifyAdmin(`Mercato.help : retour sur ${c.name}`, `${items.map((i) => `${i.kind} : ${i.value}`).join("\n")}\n\nÀ traiter dans le back office : ${process.env.APP_URL ?? "https://mercato.help"}/admin`).catch(() => undefined);
  return ok({ ok: true, applied: agent.trusted });
}
