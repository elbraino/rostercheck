import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";
import { imagesFor } from "@/lib/wikidata";
import { apiFootballEnabled } from "@/lib/apifootball";
import { backfillAfPhotos } from "@/lib/photos";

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
    return ok(await backfillAfPhotos(limit));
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
