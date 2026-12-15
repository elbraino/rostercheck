import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Open correction proposals (from agents or from the AI web check). */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const rows = await q(
    `SELECT s.id, s.contact_id AS "contactId", s.source, s.kind, s.value, s.created_at AS "createdAt",
            c.name, c.label, c.club, a.name AS "by", c.enrichment->'sources' AS sources
     FROM rc_suggestions s JOIN rc_contacts c ON c.id = s.contact_id LEFT JOIN rc_agents a ON a.id = s.agent_id
     WHERE s.status = 'open' ORDER BY s.source, s.created_at DESC LIMIT 500`,
  );
  return ok({ suggestions: rows });
}

/** Bulk-create AI proposals: { items: [{ contactId, kind, value }] }. */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ items?: Array<{ contactId?: string; kind?: string; value?: string }> }>(req);
  const items = (b?.items ?? []).filter((i) => i.contactId && isUuid(i.contactId) && ["name", "club", "note"].includes(i.kind ?? "") && typeof i.value === "string" && i.value.trim());
  if (!items.length) return jsonError("Aucune proposition.", 400);
  let n = 0;
  for (const i of items.slice(0, 2000)) {
    const r = await q("INSERT INTO rc_suggestions (id, contact_id, source, kind, value) VALUES ($1,$2,'ia',$3,$4) ON CONFLICT DO NOTHING RETURNING id",
      [crypto.randomUUID(), i.contactId, i.kind, i.value!.trim().slice(0, 500)]);
    n += r.length;
  }
  return ok({ created: n });
}
