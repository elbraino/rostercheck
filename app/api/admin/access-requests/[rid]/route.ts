import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Mark a request accepted (with the user created for it) or refused. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ rid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { rid } = await params;
  if (!isUuid(rid)) return jsonError("Demande introuvable.", 404);
  const b = await readJson<{ status?: "accepted" | "refused" | "open"; agentId?: string }>(req);
  if (!b?.status || !["accepted", "refused", "open"].includes(b.status)) return jsonError("Statut invalide.", 400);
  const agentId = b.agentId && isUuid(b.agentId) ? b.agentId : null;
  const r = await q("UPDATE rc_access_requests SET status = $2, agent_id = COALESCE($3, agent_id), resolved_at = CASE WHEN $2 = 'open' THEN NULL ELSE now() END WHERE id = $1 RETURNING id", [rid, b.status, agentId]);
  if (!r.length) return jsonError("Demande introuvable.", 404);
  return ok({ ok: true });
}
