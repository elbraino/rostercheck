import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal, withDeviceCookie } from "@/lib/devices";
import { logEvent } from "@/lib/events";
import { TERMS_VERSION } from "@/lib/terms";
import { isUuid, jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const lim = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? n : d; };

/** Full numbers of ONE contact, on an authorised device, within hourly / daily limits. Every reveal is logged. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ contactId?: string }>(req);
  if (!b?.contactId || !isUuid(b.contactId)) return jsonError("Requête invalide.", 400);
  const [agent] = await q<{ id: string; full: boolean; team: boolean; trusted: boolean }>(
    "SELECT id, COALESCE(full_until > now(), false) AS full, team, trusted FROM rc_agents WHERE token = $1 AND terms_version = $2", [token, TERMS_VERSION]);
  if (!agent) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, agent.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
  const [c] = await q<{ phones: string[]; emails: string[] }>(
    `SELECT c.phones, c.emails FROM rc_contacts c WHERE c.id = $1 AND NOT ((COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent') AND EXISTS (SELECT 1 FROM rc_agents ha WHERE ha.id = $2 AND (ha.hide_agents OR NOT (ha.team OR COALESCE(ha.full_until > now(), false)))))
       AND ($4::boolean OR (NOT c.private AND ($3::boolean OR EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $2 AND u.contact_id = c.id))))`,
    [b.contactId, agent.id, agent.full, agent.team],
  );
  if (!c) return jsonError("Introuvable.", 404);
  // Already revealed today: free (re-opening a card is not a new reveal).
  const [seen] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_events WHERE agent_id = $1 AND kind = 'reveal' AND contact_id = $2 AND created_at > now() - interval '1 day'", [agent.id, b.contactId]);
  if (!seen?.n) {
    if (!agent.trusted) {
      const [{ h, d }] = await q<{ h: number; d: number }>(
        `SELECT COUNT(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS h, COUNT(*)::int AS d
         FROM rc_events WHERE agent_id = $1 AND kind = 'reveal' AND created_at > now() - interval '1 day'`, [agent.id]);
      if (h >= lim("REVEAL_HOURLY", 40) || d >= lim("REVEAL_DAILY", 150)) {
        await logEvent(req, agent.id, "reveal_blocked", b.contactId);
        return withDeviceCookie(jsonError(h >= lim("REVEAL_HOURLY", 40) ? "Limite horaire de numéros atteinte. Réessayez plus tard." : "Limite quotidienne de numéros atteinte.", 429), dev);
      }
    }
    await logEvent(req, agent.id, "reveal", b.contactId);
  }
  return withDeviceCookie(ok({ phones: c.phones, emails: c.emails }), dev);
}
