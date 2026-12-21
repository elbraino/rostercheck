import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { afHourlyAllowance, afLiveLimits, afUsedThisHour, apiFootballEnabled } from "@/lib/apifootball";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { runJob } from "@/lib/jobs";
import { jsonError, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** API-Football calls per refreshed player: club history, transfers, current squads, injuries (+1 search when not matched yet). */
const CALLS_PER_PLAYER = 4.5;
/** Contacts per chunk, and when to stop starting new chunks (the cron's curl gives up after 90 s). */
const CHUNK = 4;
const TIME_BUDGET_MS = 55_000;

/**
 * Status refresh of the contacts users can see, run every hour by the refresh-cron service (several calls per run).
 * Spends an even share of the API-Football budget each hour (see afHourlyAllowance), on:
 *   0. contacts renamed since their status was made (any category): identified again under the new name,
 *   1. statuses still carrying an old AI (web) club, whatever their age: redone from API-Football,
 *   2. players never checked against API-Football (they still show a Wikidata-only status),
 *   3. then the oldest statuses, none refreshed more than once every REFRESH_MIN_HOURS (default 12).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return jsonError("Unauthorized", 401);
  const budget = apiFootballEnabled() ? await afHourlyAllowance() : null;
  if (budget && budget.allowance < 3) return ok({ skipped: "hourly API-Football share used", ...budget });
  // One run at a time: the cron calls every ~90 s, a slow run (Wikidata lookups) would otherwise overlap the next.
  const [busy] = await q<{ x: number }>("SELECT 1 AS x FROM rc_job_runs WHERE job = 'refresh' AND finished_at IS NULL AND started_at > now() - interval '6 minutes'");
  if (busy) return ok({ skipped: "previous run still working" });
  return ok(await runJob("refresh", async () => {
    const cap = Math.min(Math.max(Number(process.env.CRON_BATCH ?? 40) || 40, 1), 200);
    const limit = budget ? Math.max(1, Math.min(cap, Math.floor(budget.allowance / CALLS_PER_PLAYER))) : cap;
    const minHours = Math.max(1, Number(process.env.REFRESH_MIN_HOURS ?? 12) || 12);
    const rows = await q<ContactRow>(
      `SELECT c.* FROM rc_contacts c
       WHERE (c.result->>'name' IS DISTINCT FROM c.name AND c.result IS NOT NULL AND c.classified_at < now() - interval '10 minutes')
          OR (c.result->>'category' IN ('tm_profile','player_no_tm')
              AND (c.classified_at < now() - make_interval(hours => $2) OR ((c.result->'sources') ? 'web' AND c.classified_at < now() - interval '1 hour'))
              AND (EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.contact_id = c.id)
                   OR EXISTS (SELECT 1 FROM rc_agents a WHERE a.full_until > now() OR a.team)))
       ORDER BY (c.result->>'name' IS DISTINCT FROM c.name AND c.last_error IS NULL) DESC, ((c.result->'sources') ? 'web') DESC, (c.result->>'profile' = 'player' AND c.result->>'afCheckedAt' IS NULL) DESC, c.classified_at ASC
       LIMIT $1`,
      [limit, minHours],
    );
    // Small chunks until the time budget or this hour's API-Football share runs out; the rest waits for the next call.
    const started = Date.now();
    let done = 0, failed = 0, candidates = 0;
    for (let i = 0; i < rows.length && Date.now() - started < TIME_BUDGET_MS; i += CHUNK) {
      if (budget && i > 0 && (await afUsedThisHour()) >= budget.target) break;
      const chunk = rows.slice(i, i + CHUNK);
      candidates += chunk.length;
      const r = await classifyAndStore(chunk, true);
      done += r.done; failed += r.failed;
    }
    await q("DELETE FROM rc_cache WHERE key LIKE 'afh:%' AND fetched_at < now() - interval '2 days'").catch(() => undefined);
    return { candidates, done, failed, seconds: Math.round((Date.now() - started) / 1000), apiFootball: budget && { ...budget, usedHourNow: await afUsedThisHour(), plan: afLiveLimits() } };
  }));
}
