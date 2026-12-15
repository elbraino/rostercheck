import { type NextRequest } from "next/server";
import { createCode } from "@/lib/access";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Create a single-use code bound to this agent. { kind: "quota"|"full", quota?, days?, label? } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ kind?: string; quota?: number; days?: number | null; label?: string }>(req);
  const kind = b?.kind === "full" ? "full" : b?.kind === "quota" ? "quota" : null;
  if (!kind) return jsonError("Type de code invalide.", 400);
  const [agent] = await q("SELECT id FROM rc_agents WHERE id = $1", [id]);
  if (!agent) return jsonError("Introuvable.", 404);
  try {
    const code = await createCode({ kind, quota: b?.quota ? Number(b.quota) : null, days: b?.days ? Number(b.days) : null, agentId: id, label: b?.label?.slice(0, 120) ?? null });
    return ok({ code });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "Erreur", 400);
  }
}

/** Revoke: DELETE ?codeId=<uuid> */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const codeId = req.nextUrl.searchParams.get("codeId") ?? "";
  if (!isUuid(id) || !isUuid(codeId)) return jsonError("Introuvable.", 404);
  const rows = await q("UPDATE rc_codes SET revoked = true WHERE id = $1 AND agent_id = $2 AND redeemed_by IS NULL RETURNING id", [codeId, id]);
  return rows.length ? ok({ ok: true }) : jsonError("Code introuvable ou déjà utilisé.", 404);
}
