import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal } from "@/lib/devices";
import { logEvent } from "@/lib/events";
import { jsonError, ok, readJson, sameOrigin } from "@/lib/server";
import { TERMS_VERSION } from "@/lib/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The user accepts the current access conditions (logged with date, device and truncated IP). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ version?: string; accept?: boolean }>(req);
  if (b?.version !== TERMS_VERSION) return jsonError("Conditions mises à jour, rechargez la page.", 409);
  const [a] = await q<{ id: string }>("SELECT id FROM rc_agents WHERE token = $1", [token]);
  if (!a) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, a.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
  if (b.accept === false) { await logEvent(req, a.id, "terms_refuse", null, TERMS_VERSION); return ok({ ok: true }); }
  await q("UPDATE rc_agents SET terms_version = $2, terms_accepted_at = now() WHERE id = $1", [a.id, TERMS_VERSION]);
  await logEvent(req, a.id, "terms_accept", null, TERMS_VERSION);
  return ok({ ok: true });
}
