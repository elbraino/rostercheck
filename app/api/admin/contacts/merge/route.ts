import { type NextRequest } from "next/server";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { tx, q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Merge duplicates into one contact: { keepId, mergeIds, name? }. Numbers, e-mails, unlocks, reports and proposals move to the kept contact. */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ keepId?: string; mergeIds?: string[]; name?: string }>(req);
  const keep = b?.keepId;
  const others = (b?.mergeIds ?? []).filter((x) => typeof x === "string" && isUuid(x) && x !== keep);
  if (!keep || !isUuid(keep) || !others.length) return jsonError("Requête invalide.", 400);
  await tx(async (c) => {
    await c.query(
      `UPDATE rc_contacts k SET
         phones = (SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM (SELECT unnest(phones) x FROM rc_contacts WHERE id = $1 OR id = ANY($2::uuid[])) s),
         emails = (SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM (SELECT unnest(emails) x FROM rc_contacts WHERE id = $1 OR id = ANY($2::uuid[])) s),
         private = (SELECT bool_or(private) FROM rc_contacts WHERE id = $1 OR id = ANY($2::uuid[])),
         label = COALESCE(k.label, (SELECT label FROM rc_contacts WHERE id = ANY($2::uuid[]) AND label IS NOT NULL LIMIT 1)),
         club = COALESCE(k.club, (SELECT club FROM rc_contacts WHERE id = ANY($2::uuid[]) AND club IS NOT NULL LIMIT 1)),
         name = COALESCE(NULLIF($3, ''), k.name),
         cleanup_ok = true
       WHERE k.id = $1`,
      [keep, others, typeof b?.name === "string" ? b.name.trim().slice(0, 120) : ""],
    );
    await c.query("INSERT INTO rc_unlocks (agent_id, contact_id) SELECT agent_id, $1 FROM rc_unlocks WHERE contact_id = ANY($2::uuid[]) ON CONFLICT DO NOTHING", [keep, others]);
    await c.query("UPDATE rc_reports SET contact_id = $1 WHERE contact_id = ANY($2::uuid[])", [keep, others]);
    await c.query("UPDATE rc_suggestions SET contact_id = $1 WHERE contact_id = ANY($2::uuid[]) AND status <> 'open'", [keep, others]);
    await c.query("UPDATE rc_events SET contact_id = $1 WHERE contact_id = ANY($2::uuid[])", [keep, others]);
    await c.query("DELETE FROM rc_contacts WHERE id = ANY($1::uuid[])", [others]);
  });
  if (typeof b?.name === "string" && b.name.trim()) {
    const rows = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = $1", [keep]);
    await classifyAndStore(rows, true);
  }
  return ok({ merged: others.length });
}
