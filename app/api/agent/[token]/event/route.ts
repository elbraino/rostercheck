import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal } from "@/lib/devices";
import { logEvent, touchVisit } from "@/lib/events";
import { isUuid, jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS = new Set(["call", "whatsapp", "email", "transfermarkt", "search", "filter", "ping"]);
const NO_CONTACT = new Set(["search", "filter", "ping"]);

/** Click tracking from the portal (sendBeacon): which contact was called / messaged / opened. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ kind?: string; contactId?: string; detail?: string }>(req);
  if (!b?.kind || !KINDS.has(b.kind)) return jsonError("Requête invalide.", 400);
  const contactId = NO_CONTACT.has(b.kind) ? null : b.contactId && isUuid(b.contactId) ? b.contactId : undefined;
  if (contactId === undefined) return jsonError("Requête invalide.", 400);
  const [a] = await q<{ id: string; n: number }>(
    "SELECT a.id, (SELECT COUNT(*)::int FROM rc_events e WHERE e.agent_id = a.id AND e.created_at > now() - interval '1 minute') AS n FROM rc_agents a WHERE a.token = $1", [token]);
  if (!a) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, a.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
  await touchVisit(a.id);
  if (b.kind === "ping" || a.n > 60) return ok({ ok: true });
  await logEvent(req, a.id, b.kind as "call", contactId, typeof b.detail === "string" ? b.detail.slice(0, 120) : null);
  return ok({ ok: true });
}
