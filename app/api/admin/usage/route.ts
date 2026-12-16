import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";
import { TERMS_VERSION } from "@/lib/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Per-user usage over ?days= (default 30, max 365): visits, time spent, searches, numbers shown, contacts reached. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days")) || 30, 1), 365);
  const users = await q(
    `SELECT a.id, a.name, a.last_view_at AS "lastSeen", CASE WHEN a.terms_version = $2 THEN a.terms_accepted_at END AS "termsAt",
       COUNT(e.id) FILTER (WHERE e.kind = 'view')::int AS visits,
       COALESCE(SUM(e.duration_s) FILTER (WHERE e.kind = 'view'), 0)::int AS seconds,
       COUNT(DISTINCT date_trunc('day', e.created_at)) FILTER (WHERE e.kind = 'view')::int AS "activeDays",
       COUNT(e.id) FILTER (WHERE e.kind = 'search')::int AS searches,
       COUNT(e.id) FILTER (WHERE e.kind = 'filter')::int AS filters,
       COUNT(e.id) FILTER (WHERE e.kind = 'reveal')::int AS reveals,
       COUNT(DISTINCT e.contact_id) FILTER (WHERE e.kind = 'reveal')::int AS "revealedContacts",
       COUNT(e.id) FILTER (WHERE e.kind IN ('call','whatsapp','email'))::int AS reached,
       COUNT(e.id) FILTER (WHERE e.kind = 'transfermarkt')::int AS profiles,
       COUNT(e.id) FILTER (WHERE e.kind IN ('report','suggest'))::int AS feedback,
       COUNT(e.id) FILTER (WHERE e.kind IN ('reveal_blocked','device_pending'))::int AS blocked
     FROM rc_agents a LEFT JOIN rc_events e ON e.agent_id = a.id AND e.created_at > now() - make_interval(days => $1)
     GROUP BY a.id ORDER BY a.last_view_at DESC NULLS LAST`,
    [days, TERMS_VERSION],
  );
  const [anon] = await q<{ landing: number; invalid: number }>(
    `SELECT COUNT(*) FILTER (WHERE kind = 'landing')::int AS landing, COUNT(*) FILTER (WHERE kind = 'invalid_link')::int AS invalid
     FROM rc_events WHERE agent_id IS NULL AND created_at > now() - make_interval(days => $1)`,
    [days],
  );
  return ok({ days, users, anon });
}
