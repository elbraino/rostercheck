import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal } from "@/lib/devices";
import { logEvent } from "@/lib/events";
import { notifyAdmin } from "@/lib/mail";
import { isUuid, jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** An agent flags a phone number that does not work. Goes to the admin review queue. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ contactId?: string; phone?: string; note?: string }>(req);
  if (!b?.contactId || !isUuid(b.contactId) || typeof b.phone !== "string") return jsonError("Requête invalide.", 400);
  const [agent] = await q<{ id: string; full: boolean; team: boolean; trusted: boolean }>("SELECT id, COALESCE(full_until > now(), false) AS full, team, trusted FROM rc_agents WHERE token = $1", [token]);
  if (!agent) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, agent.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
  const recent = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_reports WHERE agent_id = $1 AND created_at > now() - interval '1 hour'", [agent.id]);
  if ((recent[0]?.n ?? 0) >= 30) return jsonError("Trop de signalements. Réessayez plus tard.", 429);
  // Only numbers this agent can actually see.
  const [c] = await q<{ phones: string[] }>(
    `SELECT c.phones FROM rc_contacts c WHERE c.id = $1 AND NOT ((COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent') AND EXISTS (SELECT 1 FROM rc_agents ha WHERE ha.id = $2 AND (ha.hide_agents OR NOT (ha.team OR COALESCE(ha.full_until > now(), false))))) AND (
       $3::boolean OR (NOT c.private AND EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $2 AND u.contact_id = c.id)))`,
    [b.contactId, agent.id, agent.full, agent.team],
  );
  if (!c || !c.phones.includes(b.phone)) return jsonError("Introuvable.", 404);
  await q(
    "INSERT INTO rc_reports (id, contact_id, agent_id, phone, note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
    [crypto.randomUUID(), b.contactId, agent.id, b.phone, typeof b.note === "string" ? b.note.slice(0, 300) : null],
  );
  if (agent.trusted) {
    await q("UPDATE rc_contacts SET phones = array_remove(phones, $2) WHERE id = $1", [b.contactId, b.phone]);
    await q("UPDATE rc_reports SET status = 'removed', resolved_at = now() WHERE contact_id = $1 AND phone = $2 AND status = 'open'", [b.contactId, b.phone]);
  }
  await logEvent(req, agent.id, "report", b.contactId, b.phone);
  await notifyAdmin("Mercato.help : numéro signalé", `Numéro signalé comme erroné : ${b.phone}\n\nÀ traiter dans le back office : ${process.env.APP_URL ?? "https://mercato.help"}/admin`).catch(() => undefined);
  return ok({ ok: true });
}
