import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Open "wrong number" reports, grouped by contact + phone. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const rows = await q(
    `SELECT r.contact_id AS "contactId", r.phone, c.name, c.label, c.phones, COUNT(*)::int AS reports,
            MAX(r.created_at) AS "lastAt", array_agg(DISTINCT a.name) FILTER (WHERE a.name IS NOT NULL) AS "by",
            (array_agg(r.note) FILTER (WHERE r.note IS NOT NULL))[1] AS note
     FROM rc_reports r JOIN rc_contacts c ON c.id = r.contact_id LEFT JOIN rc_agents a ON a.id = r.agent_id
     WHERE r.status = 'open'
     GROUP BY r.contact_id, r.phone, c.name, c.label, c.phones
     ORDER BY MAX(r.created_at) DESC`,
  );
  return ok({ reports: rows });
}
