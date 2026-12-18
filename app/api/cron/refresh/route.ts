import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { runJob } from "@/lib/jobs";
import { jsonError, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily refresh of player statuses the agents can actually see (unlocked, or full-access agents).
 * Oldest first, capped per run to respect the API-Football quota. Vercel Cron sends Bearer CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return jsonError("Unauthorized", 401);
  return ok(await runJob("refresh", async () => {
  const limit = Math.min(Math.max(Number(process.env.CRON_BATCH ?? 40) || 40, 1), 200);
  const rows = await q<ContactRow>(
    `SELECT c.* FROM rc_contacts c
     WHERE c.result->>'category' IN ('tm_profile','player_no_tm')
       AND c.classified_at < now() - interval '20 hours'
       AND (EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.contact_id = c.id)
            OR EXISTS (SELECT 1 FROM rc_agents a WHERE a.full_until > now() OR a.team))
     ORDER BY c.classified_at ASC LIMIT $1`,
    [limit],
  );
  const res = await classifyAndStore(rows, true);
  return { candidates: rows.length, ...res };
  }));
}
