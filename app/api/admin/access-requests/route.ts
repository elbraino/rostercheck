import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Access requests: open ones first, then the last 30 days. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const requests = await q(
    `SELECT r.id, r.name, r.org, r.phone, r.email, r.referrer, r.message, r.status, r.created_at AS "createdAt", r.resolved_at AS "resolvedAt",
            r.agent_id AS "agentId", a.name AS "agentName"
     FROM rc_access_requests r LEFT JOIN rc_agents a ON a.id = r.agent_id
     WHERE r.status = 'open' OR r.created_at > now() - interval '30 days'
     ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 200`);
  return ok({ requests });
}
