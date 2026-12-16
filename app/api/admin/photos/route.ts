import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";
import { imagesFor } from "@/lib/wikidata";
import { afPhoto, apiFootballEnabled } from "@/lib/apifootball";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Backfill portraits (Wikimedia Commons via Wikidata P18) on already-classified contacts. */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  // ?source=af: portraits from API-Football (exact birth date), for identified people Wikidata has no picture of.
  if (req.nextUrl.searchParams.get("source") === "af") {
    if (!apiFootballEnabled()) return ok({ checked: 0, withPhoto: 0, error: "API-Football non configuré" });
    const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 30, 60);
    const todo = await q<{ id: string; name: string; birth: string; profile: string | null }>(
      `SELECT id, COALESCE(result->>'matchedName', name) AS name, result->>'birthDate' AS birth, result->>'profile' AS profile FROM rc_contacts
       WHERE result->>'category' IN ('tm_profile','to_verify') AND COALESCE(result->>'photo', '') = '' AND result->>'birthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         AND COALESCE(result->>'profile', '') <> 'deceased' AND result->>'afPhotoTried' IS NULL
       ORDER BY CASE result->>'profile' WHEN 'player' THEN 0 WHEN 'coach' THEN 1 WHEN 'official' THEN 2 ELSE 3 END, created_at LIMIT $1`, [limit]);
    let n = 0;
    for (const r of todo) {
      let url: string | null = null;
      try { url = await afPhoto(r.name, r.birth, r.profile === "coach"); } catch { break; } // budget / API error: stop, retry later
      await q(`UPDATE rc_contacts SET result = result || jsonb_build_object('afPhotoTried', now()::text) || CASE WHEN $2::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('photo', $2::text) END WHERE id = $1`, [r.id, url]);
      if (url) n++;
    }
    return ok({ checked: todo.length, withPhoto: n });
  }
  const rows = await q<{ id: string; qid: string }>(
    `SELECT id, result->>'wikidataId' AS qid FROM rc_contacts
     WHERE result->>'wikidataId' IS NOT NULL AND COALESCE(result->>'photo', '') = '' LIMIT 1500`,
  );
  const imgs = await imagesFor([...new Set(rows.map((r) => r.qid))]);
  let n = 0;
  for (const r of rows) {
    const url = imgs.get(r.qid);
    if (!url) continue;
    await q(`UPDATE rc_contacts SET result = jsonb_set(result, '{photo}', to_jsonb($2::text)) WHERE id = $1`, [r.id, url]);
    n++;
  }
  return ok({ checked: rows.length, withPhoto: n });
}
