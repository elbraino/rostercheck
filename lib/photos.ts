import { afPhoto, apiFootballEnabled } from "./apifootball";
import { q } from "./db";

/** Portraits from API-Football (exact birth date) for identified people without a picture; each contact is tried once. */
export async function backfillAfPhotos(limit: number): Promise<{ checked: number; withPhoto: number }> {
  if (!apiFootballEnabled()) return { checked: 0, withPhoto: 0 };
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
    return { checked: todo.length, withPhoto: n };
}
