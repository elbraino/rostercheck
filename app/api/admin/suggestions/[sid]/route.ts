import { type NextRequest } from "next/server";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** approve: apply the name/club to the contact and re-classify. reject: close it. Optional value overrides the proposal. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ sid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { sid } = await params;
  const b = await readJson<{ action?: "approve" | "reject"; value?: string }>(req);
  if (!isUuid(sid) || !["approve", "reject"].includes(b?.action ?? "")) return jsonError("Requête invalide.", 400);
  const [s] = await q<{ contact_id: string; kind: string; value: string }>("SELECT contact_id, kind, value FROM rc_suggestions WHERE id = $1 AND status = 'open'", [sid]);
  if (!s) return jsonError("Introuvable.", 404);
  if (b!.action === "approve" && s.kind !== "note") {
    const value = (typeof b!.value === "string" && b!.value.trim() ? b!.value : s.value).trim().slice(0, s.kind === "name" ? 120 : 80);
    const [row] = await q<ContactRow>(`UPDATE rc_contacts SET ${s.kind === "name" ? "name" : "club"} = $2 WHERE id = $1 RETURNING *`, [s.contact_id, value]);
    if (row) await classifyAndStore([row], true);
    // Same kind of proposal on the same contact is now settled.
    await q("UPDATE rc_suggestions SET status = 'rejected', resolved_at = now() WHERE contact_id = $1 AND kind = $2 AND status = 'open' AND id <> $3", [s.contact_id, s.kind, sid]);
  }
  await q("UPDATE rc_suggestions SET status = $2, resolved_at = now() WHERE id = $1", [sid, b!.action === "approve" ? "approved" : "rejected"]);
  return ok({ ok: true });
}
