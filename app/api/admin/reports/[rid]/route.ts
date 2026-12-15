import { type NextRequest } from "next/server";
import { tx } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Resolve reports for one contact + phone. rid = contact id. remove: drop the number. dismiss: keep it. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ rid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { rid } = await params;
  const b = await readJson<{ phone?: string; action?: "remove" | "dismiss" }>(req);
  if (!isUuid(rid) || typeof b?.phone !== "string" || !["remove", "dismiss"].includes(b.action ?? "")) return jsonError("Requête invalide.", 400);
  await tx(async (c) => {
    if (b.action === "remove") await c.query("UPDATE rc_contacts SET phones = array_remove(phones, $2) WHERE id = $1", [rid, b.phone]);
    await c.query("UPDATE rc_reports SET status = $3, resolved_at = now() WHERE contact_id = $1 AND phone = $2 AND status = 'open'", [rid, b.phone, b.action === "remove" ? "removed" : "dismissed"]);
  });
  return ok({ ok: true });
}
