import { type NextRequest } from "next/server";
import { validToken } from "@/lib/access";
import { loadAgentView } from "@/lib/agentView";
import { q } from "@/lib/db";
import { logEvent, logView } from "@/lib/events";
import { checkDevice, deviceRefusal, withDeviceCookie } from "@/lib/devices";
import { jsonError, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!validToken(token)) return jsonError("Lien invalide.", 404);
  try {
    const view = await loadAgentView(token);
    if (!view) { await logEvent(req, null, "invalid_link", null, token.slice(0, 6) + "…"); return jsonError("Lien invalide.", 404); }
    const [a] = await q<{ id: string }>("SELECT id FROM rc_agents WHERE token = $1", [token]);
    if (!a) return jsonError("Lien invalide.", 404);
    const dev = await checkDevice(req, a.id);
    if (dev.status !== "ok") return deviceRefusal(dev);
    await logView(req, a.id);
    return withDeviceCookie(ok(view), dev);
  } catch (e) {
    console.error(e);
    return jsonError("Service indisponible.", 503);
  }
}
