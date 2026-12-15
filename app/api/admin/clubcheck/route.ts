import { type NextRequest } from "next/server";
import { runClubCheck } from "@/lib/clubcheck";
import type { ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Re-verify players' current club by web search. { ids? } or next players not checked in the last `days` (default 7). Max 5 per call. */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ ids?: string[]; days?: number; limit?: number }>(req);
  const limit = Math.min(Math.max(Number(b?.limit) || 5, 1), 5);
  const ids = (b?.ids ?? []).filter((x) => typeof x === "string" && isUuid(x)).slice(0, limit);
  const rows = ids.length
    ? await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = ANY($1::uuid[])", [ids])
    : await q<ContactRow>(
        `SELECT * FROM rc_contacts WHERE result->>'profile' = 'player' AND result->>'category' IN ('tm_profile','to_verify')
           AND (club_check IS NULL OR (club_check->>'checkedAt')::timestamptz < now() - make_interval(days => $1::int))
         ORDER BY (club_check IS NULL) DESC, created_at LIMIT $2`,
        [Math.max(0, Number(b?.days ?? 7)), limit],
      );
  const [{ left }] = await q<{ left: number }>(
    `SELECT COUNT(*)::int AS left FROM rc_contacts WHERE result->>'profile' = 'player' AND result->>'category' IN ('tm_profile','to_verify')
       AND (club_check IS NULL OR (club_check->>'checkedAt')::timestamptz < now() - make_interval(days => $1::int))`, [Math.max(0, Number(b?.days ?? 7))]);
  const results = await Promise.all(rows.map((c) => runClubCheck(c)));
  return ok({ results, remaining: Math.max(0, left - rows.length) });
}
