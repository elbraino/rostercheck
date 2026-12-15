import { type NextRequest } from "next/server";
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
  const devices = await q(`SELECT id, label, ip, status, first_seen AS "firstSeen", last_seen AS "lastSeen" FROM rc_devices WHERE agent_id = $1 ORDER BY first_seen`, [id]);
  return ok({ devices, max: Number(process.env.DEVICE_MAX ?? 2) || 2 });
}

/** { deviceId, status: ok | blocked } or { deviceId, remove: true } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const b = await readJson<{ deviceId?: string; status?: string; remove?: boolean }>(req);
  if (!isUuid(id) || !b?.deviceId || !isUuid(b.deviceId)) return jsonError("Requête invalide.", 400);
  if (b.remove) await q("DELETE FROM rc_devices WHERE id = $1 AND agent_id = $2", [b.deviceId, id]);
  else if (b.status === "ok" || b.status === "blocked") await q("UPDATE rc_devices SET status = $3 WHERE id = $1 AND agent_id = $2", [b.deviceId, id, b.status]);
  else return jsonError("Requête invalide.", 400);
  return ok({ ok: true });
}
