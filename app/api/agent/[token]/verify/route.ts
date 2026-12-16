import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal } from "@/lib/devices";
import { logEvent } from "@/lib/events";
import { applyVerification } from "@/lib/verify";
import { isUuid, jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** "C'est bien lui" / "Pas lui" on a matched profile. Trusted users apply at once; others go to the admin queue. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ contactId?: string; ok?: boolean }>(req);
  if (!b?.contactId || !isUuid(b.contactId) || typeof b.ok !== "boolean") return jsonError("Requête invalide.", 400);
  const [agent] = await q<{ id: string; name: string; full: boolean; team: boolean; trusted: boolean }>(
    "SELECT id, name, COALESCE(full_until > now(), false) AS full, team, trusted FROM rc_agents WHERE token = $1", [token]);
  if (!agent) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, agent.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
  const [c] = await q<{ id: string; qid: string | null }>(
    `SELECT c.id, c.result->>'wikidataId' AS qid FROM rc_contacts c WHERE c.id = $1 AND NOT ((COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent') AND EXISTS (SELECT 1 FROM rc_agents ha WHERE ha.id = $2 AND (ha.hide_agents OR NOT (ha.team OR COALESCE(ha.full_until > now(), false)))))
       AND ($4::boolean OR (NOT c.private AND ($3::boolean OR EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $2 AND u.contact_id = c.id))))`,
    [b.contactId, agent.id, agent.full, agent.team],
  );
  if (!c?.qid) return jsonError("Introuvable.", 404);
  await logEvent(req, agent.id, "suggest", c.id, b.ok ? "verify: c'est lui" : "verify: pas lui");
  if (agent.trusted) {
    const result = await applyVerification(c.id, b.ok, { id: agent.id, name: agent.name });
    return ok({ applied: true, result });
  }
  await q("INSERT INTO rc_suggestions (id, contact_id, agent_id, source, kind, value) VALUES ($1,$2,$3,'agent','verify',$4) ON CONFLICT DO NOTHING",
    [crypto.randomUUID(), c.id, agent.id, JSON.stringify({ ok: b.ok, qid: c.qid, by: agent.name, byId: agent.id })]);
  return ok({ applied: false });
}
