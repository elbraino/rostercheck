import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Activity log: ?agentId= &kind= &limit= (max 500). */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const sp = req.nextUrl.searchParams;
  const agentId = sp.get("agentId");
  const kind = sp.get("kind");
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 100, 1), 500);
  const where: string[] = [];
  const vals: unknown[] = [];
  if (agentId && isUuid(agentId)) { vals.push(agentId); where.push(`e.agent_id = $${vals.length}`); }
  if (kind && /^[a-z_]{2,20}$/.test(kind)) { vals.push(kind); where.push(`e.kind = $${vals.length}`); }
  vals.push(limit);
  const events = await q(
    `SELECT e.id, e.kind, e.detail, e.duration_s AS duration, e.ip, e.ua, e.created_at AS "at", e.agent_id AS "agentId", a.name AS "agent", e.contact_id AS "contactId", c.name AS "contact"
     FROM rc_events e LEFT JOIN rc_agents a ON a.id = e.agent_id LEFT JOIN rc_contacts c ON c.id = e.contact_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY e.created_at DESC LIMIT $${vals.length}`,
    vals,
  );
  const stats = await q(
    `SELECT kind, COUNT(*)::int AS n, COUNT(DISTINCT agent_id)::int AS users FROM rc_events
     WHERE created_at > now() - interval '7 days' ${agentId && isUuid(agentId) ? "AND agent_id = $1" : ""} GROUP BY kind`,
    agentId && isUuid(agentId) ? [agentId] : [],
  );
  return ok({ events, stats });
}
