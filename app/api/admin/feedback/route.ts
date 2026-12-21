import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Users' feedback (corrections and wrong-number reports), open ones first, with what the card showed then and now.
 * Archived AI proposals only with ?ia=1 (AI checks are off; kept for the record).
 */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days")) || 30, 1), 365);
  const ia = req.nextUrl.searchParams.get("ia") === "1";
  const items = await q(
    `SELECT * FROM (
       SELECT s.id::text, 'suggestion' AS type, s.source, s.kind, s.value, NULL AS phone, s.before, s.status, s.auto, s.created_at AS "at", s.resolved_at AS "resolvedAt",
              c.id AS "contactId", c.name, c.result->>'statusText' AS "shownNow", c.result->>'profile' AS profile, a.name AS "by"
       FROM rc_suggestions s JOIN rc_contacts c ON c.id = s.contact_id LEFT JOIN rc_agents a ON a.id = s.agent_id
       WHERE (s.status = 'open' OR s.created_at > now() - make_interval(days => $1)) AND (s.source = 'agent' OR $2::boolean)
       UNION ALL
       SELECT r.id::text, 'report', 'agent', 'phone', r.phone || COALESCE(' · ' || r.note, ''), r.phone, NULL, r.status, false, r.created_at, r.resolved_at,
              c.id, c.name, NULL, NULL, a.name
       FROM rc_reports r JOIN rc_contacts c ON c.id = r.contact_id LEFT JOIN rc_agents a ON a.id = r.agent_id
       WHERE (r.status = 'open' OR r.created_at > now() - make_interval(days => $1)) AND NOT $2::boolean
     ) x ORDER BY (status = 'open') DESC, COALESCE("resolvedAt", "at") DESC LIMIT 1000`,
    [days, ia],
  );
  const [{ n: archived }] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_suggestions WHERE source = 'ia'");
  return ok({ days, items, archivedAi: archived });
}
