import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { afHourlyAllowance, apiFootballEnabled } from "@/lib/apifootball";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { runJob } from "@/lib/jobs";
import { jsonError, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** API-Football calls per refreshed player: club history, transfers, injuries (+1 search when not matched yet). */
const CALLS_PER_PLAYER = 3.5;

/**
 * Status refresh of the contacts users can see, run every hour by the refresh-cron service (several calls per run).
 * Spends an even share of the API-Football budget each hour (see afHourlyAllowance), on:
 *   1. players never checked against API-Football (they still show a Wikidata-only status),
 *   2. then the oldest statuses, none refreshed more than once every REFRESH_MIN_HOURS (default 12).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return jsonError("Unauthorized", 401);
  const budget = apiFootballEnabled() ? await afHourlyAllowance() : null;
  if (budget && budget.allowance < 3) return ok({ skipped: "hourly API-Football share used", ...budget });
  return ok(await runJob("refresh", async () => {
    const cap = Math.min(Math.max(Number(process.env.CRON_BATCH ?? 40) || 40, 1), 200);
    const limit = budget ? Math.max(1, Math.min(cap, Math.floor(budget.allowance / CALLS_PER_PLAYER))) : cap;
    const minHours = Math.max(1, Number(process.env.REFRESH_MIN_HOURS ?? 12) || 12);
    const rows = await q<ContactRow>(
      `SELECT c.* FROM rc_contacts c
       WHERE c.result->>'category' IN ('tm_profile','player_no_tm')
         AND c.classified_at < now() - make_interval(hours => $2)
         AND (EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.contact_id = c.id)
              OR EXISTS (SELECT 1 FROM rc_agents a WHERE a.full_until > now() OR a.team))
       ORDER BY (c.result->>'profile' = 'player' AND c.result->>'afCheckedAt' IS NULL) DESC, c.classified_at ASC
       LIMIT $1`,
      [limit, minHours],
    );
    const res = await classifyAndStore(rows, true);
    await q("DELETE FROM rc_cache WHERE key LIKE 'afh:%' AND fetched_at < now() - interval '2 days'").catch(() => undefined);
    return { candidates: rows.length, ...res, apiFootball: budget };
  }));
}
