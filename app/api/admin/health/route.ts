import { type NextRequest } from "next/server";
import { afDailyBudget, afHourlyAllowance, afLiveLimits, afUsedToday } from "@/lib/apifootball";
import { aiCreditProblem } from "@/lib/ai";
import { q } from "@/lib/db";
import { jobStatuses } from "@/lib/jobs";
import { mailConfigured } from "@/lib/mail";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Background jobs and data sources at a glance: last runs, errors, quotas, stale statuses. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const [jobs, afUsed, [stale], hour, aiCredit] = await Promise.all([
    jobStatuses(),
    process.env.API_FOOTBALL_KEY ? afUsedToday().catch(() => null) : Promise.resolve(null),
    q<{ visible: number; stale: number; errors: number; players: number; playersAf: number; playersUnchecked: number }>(
      `SELECT COUNT(*)::int AS visible,
              COUNT(*) FILTER (WHERE classified_at < now() - interval '3 days')::int AS stale,
              COUNT(*) FILTER (WHERE last_error IS NOT NULL)::int AS errors,
              COUNT(*) FILTER (WHERE result->>'profile' = 'player')::int AS players,
              COUNT(*) FILTER (WHERE result->>'profile' = 'player' AND (result->'sources') ? 'api-football')::int AS "playersAf",
              COUNT(*) FILTER (WHERE result->>'profile' = 'player' AND result->>'afCheckedAt' IS NULL)::int AS "playersUnchecked"
       FROM rc_contacts c WHERE c.result->>'category' IN ('tm_profile','player_no_tm')
         AND (EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.contact_id = c.id) OR EXISTS (SELECT 1 FROM rc_agents a WHERE a.full_until > now() OR a.team))`),
    process.env.API_FOOTBALL_KEY ? afHourlyAllowance().catch(() => null) : Promise.resolve(null),
    aiCreditProblem().catch(() => null),
  ]);
  return ok({
    jobs,
    sources: {
      apiFootball: process.env.API_FOOTBALL_KEY ? { usedToday: afUsed, dailyBudget: afDailyBudget(), hour, plan: afLiveLimits() } : null,
      ai: Boolean(process.env.OSINT_API_KEY),
      aiCredit,
    },
    statuses: stale,
    mail: mailConfigured(),
  });
}
