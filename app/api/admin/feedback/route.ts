import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Feedback history: every correction (users + AI, approved / rejected / auto-applied) and every wrong-number report. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days")) || 30, 1), 365);
  const items = await q(
    `SELECT * FROM (
       SELECT s.id::text, 'suggestion' AS type, s.source, s.kind, s.value, s.status, s.auto, s.created_at AS "at", s.resolved_at AS "resolvedAt",
              c.id AS "contactId", c.name, a.name AS "by"
       FROM rc_suggestions s JOIN rc_contacts c ON c.id = s.contact_id LEFT JOIN rc_agents a ON a.id = s.agent_id
       WHERE s.created_at > now() - make_interval(days => $1)
       UNION ALL
       SELECT r.id::text, 'report', 'agent', 'phone', r.phone || COALESCE(' · ' || r.note, ''), r.status, false, r.created_at, r.resolved_at,
              c.id, c.name, a.name
       FROM rc_reports r JOIN rc_contacts c ON c.id = r.contact_id LEFT JOIN rc_agents a ON a.id = r.agent_id
       WHERE r.created_at > now() - make_interval(days => $1)
     ) x ORDER BY COALESCE("resolvedAt", "at") DESC LIMIT 1000`,
    [days],
  );
  return ok({ days, items });
}
