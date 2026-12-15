import { classifyAndStore, type ContactRow, type Verified } from "./contacts";
import { q } from "./db";
import type { ContactResult } from "./types";

export { verifyLevel, type VerifyLevel } from "./verifyLevel";

/** Apply a confirmation. ok: lock this profile. not ok: exclude it and look again among other namesakes. */
export async function applyVerification(contactId: string, ok: boolean, who: { id: string | null; name: string | null }): Promise<ContactResult | null> {
  const [c] = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = $1", [contactId]);
  if (!c?.result?.wikidataId && ok) return c?.result ?? null;
  const qid = c?.result?.wikidataId ?? null;
  const v: Verified = { ok, by: who.name, byId: who.id, qid, at: new Date().toISOString() };
  if (ok) {
    await q("UPDATE rc_contacts SET verified = $2, pin_wikidata = $3 WHERE id = $1", [contactId, JSON.stringify(v), qid]);
    const result = c.result ? { ...c.result, category: "tm_profile" as const } : null;
    if (result) await q("UPDATE rc_contacts SET result = $2 WHERE id = $1", [contactId, JSON.stringify(result)]);
    return result;
  }
  const [row] = await q<ContactRow>(
    `UPDATE rc_contacts SET verified = $2, pin_wikidata = NULL, pin_af = NULL,
       excluded_qids = CASE WHEN $3::text IS NULL OR $3 = ANY(excluded_qids) THEN excluded_qids ELSE array_append(excluded_qids, $3) END
     WHERE id = $1 RETURNING *`,
    [contactId, JSON.stringify(v), qid],
  );
  if (row) await classifyAndStore([row], true);
  const [fresh] = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = $1", [contactId]);
  return fresh?.result ?? null;
}
