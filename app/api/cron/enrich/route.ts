import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import type { ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { enrichConfigured, enrichContact } from "@/lib/enrich";
import { pickPlayers, processRepresentation } from "@/lib/represent";
import { runClubCheck } from "@/lib/clubcheck";
import { backfillAfPhotos } from "@/lib/photos";
import { refreshNews } from "@/lib/news";
import { extractOrgs } from "@/lib/orgextract";
import { checkLateJobs, runJob, type StepErrors } from "@/lib/jobs";
import { jsonError, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim();

/**
 * Background web (AI) checks, a few contacts per call (cron every few minutes).
 * Order: contacts with no identified profile, then namesakes / to verify, then players whose
 * current club is not confirmed by API-Football. High-confidence results show as a dated "Web" line;
 * name and club changes go to the admin approval queue. Capped per day by ENRICH_DAILY.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return jsonError("Unauthorized", 401);
  const out = await runJob("enrich", (errs) => enrich(errs));
  await checkLateJobs().catch(() => undefined);
  return ok(out);
}

async function enrich(errs: StepErrors) {
  // Portraits for newly identified contacts (API-Football, independent of the AI key).
  const photos = await backfillAfPhotos(Number(process.env.PHOTO_BATCH ?? 8) || 8).catch((e) => { errs.add("portraits", e); return null; });
  // Headlines for players and coaches (Google News, free), each once a day.
  const news = await refreshNews(Number(process.env.NEWS_BATCH ?? 6) || 6).catch((e) => { errs.add("actu", e); return null; });
  if (!enrichConfigured()) return { skipped: "OSINT_API_KEY missing", photos, news };
  // First use of the AI budget: current club of players from Transfermarkt (source of truth).
  // Never checked first, then any active player not re-checked for 14 days.
  const stale = await q<ContactRow>(
    `SELECT * FROM rc_contacts WHERE result->>'category' IN ('tm_profile','to_verify') AND result->>'transfermarktUrl' IS NOT NULL
       AND (result->>'profile' = 'player' OR (result->>'profile' IN ('ex_player','unknown') AND club_check IS NULL AND (result->>'birthDate') > '1984'))
       AND (club_check IS NULL OR (club_check->>'checkedAt')::timestamptz < now() - interval '14 days')
     ORDER BY (club_check IS NULL) DESC, (result->>'profile' = 'player') DESC, (club_check->>'checkedAt') NULLS FIRST, created_at LIMIT $1`,
    [Math.min(Number(process.env.CLUB_BATCH ?? 3) || 3, 6)],
  );
  const clubs = await Promise.all(stale.map((c) => runClubCheck(c)));
  // Club / function written in book labels (one batch per run).
  await extractOrgs(30).catch((e) => { errs.add("club/fonction (IA)", e); return null; });
  const daily = Number(process.env.ENRICH_DAILY ?? 800);
  const [{ n: today }] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_contacts WHERE (enrichment->>'checkedAt')::timestamptz > now() - interval '1 day'");
  if (today >= daily) return { skipped: "daily cap", today, clubs: clubs.length };
  const batch = Math.min(Number(process.env.ENRICH_BATCH ?? 5) || 5, 8, daily - today);
  const rows = await q<ContactRow>(
    `SELECT * FROM rc_contacts
     WHERE result IS NOT NULL AND position(' ' in trim(name)) > 0
       AND (enrichment IS NULL OR (enrichment->>'checkedAt')::timestamptz < now() - interval '60 days')
     ORDER BY CASE
       WHEN result->>'category' = 'not_found' THEN 0
       WHEN result->>'category' IN ('ambiguous','to_verify') THEN 1
       WHEN result->>'profile' IN ('player','coach') AND NOT (result->'sources') ? 'api-football' THEN 2
       ELSE 3 END, created_at
     LIMIT $1`,
    [batch],
  );
  const done = await Promise.all(rows.map(async (c) => {
    try {
      const p = await enrichContact(c);
      await q("UPDATE rc_contacts SET enrichment = $2 WHERE id = $1", [c.id, JSON.stringify({ ...p, checkedAt: new Date().toISOString() })]);
      if (p.confidence !== "low") {
        if (p.matchedName && fold(p.matchedName) !== fold(c.name)) await q("INSERT INTO rc_suggestions (id, contact_id, source, kind, value) VALUES ($1,$2,'ia','name',$3) ON CONFLICT DO NOTHING", [crypto.randomUUID(), c.id, p.matchedName]);
        if (p.currentClub && fold(p.currentClub) !== fold(c.club ?? "")) await q("INSERT INTO rc_suggestions (id, contact_id, source, kind, value) VALUES ($1,$2,'ia','club',$3) ON CONFLICT DO NOTHING", [crypto.randomUUID(), c.id, p.currentClub]);
      }
      return p.confidence;
    } catch (e) {
      errs.add(`vérification web (${c.name})`, e);
      return "error";
    }
  }));
  const players = await pickPlayers(Math.min(Number(process.env.REP_BATCH ?? 3) || 3, 5));
  const reps = await Promise.all(players.map((c) => processRepresentation(c)));
  return { processed: rows.length, results: done, today: today + rows.length, representation: reps, clubs: clubs.length };
}
