import { type NextRequest } from "next/server";
import { redeem, RedeemError, validToken } from "@/lib/access";
import { q } from "@/lib/db";
import { checkDevice, deviceRefusal } from "@/lib/devices";
import { logEvent } from "@/lib/events";
import { jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  const b = await readJson<{ code?: string }>(req);
  const code = typeof b?.code === "string" ? b.code.trim() : "";
  if (code.length < 8 || code.length > 40) return jsonError("Code invalide.", 400);
  try {
    const [agent] = await q<{ id: string }>("SELECT id FROM rc_agents WHERE token = $1", [token]);
    if (!agent) return jsonError("Lien invalide.", 404);
  const dev = await checkDevice(req, agent.id);
  if (dev.status !== "ok") return deviceRefusal(dev);
    try { await redeem(agent.id, code); } catch (e) { await logEvent(req, agent.id, "redeem_fail", null, e instanceof Error ? e.message : null); throw e; }
    await logEvent(req, agent.id, "redeem_ok", null, `…${code.slice(-4)}`);
    return ok({ ok: true });
  } catch (e) {
    if (e instanceof RedeemError) return jsonError(e.message, 400);
    console.error(e);
    return jsonError("Service indisponible.", 503);
  }
}
