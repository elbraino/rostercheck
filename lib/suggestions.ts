import { classifyAndStore, type ContactRow } from "./contacts";
import { q } from "./db";
import { parseOverride } from "./override";
import { applyVerification } from "./verify";

/** approve: apply a name/club proposal and re-classify; reject: close it. Returns false if already settled. */
export async function resolveSuggestion(sid: string, action: "approve" | "reject", override?: string): Promise<boolean> {
  const [s] = await q<{ contact_id: string; kind: string; value: string }>("SELECT contact_id, kind, value FROM rc_suggestions WHERE id = $1 AND status = 'open'", [sid]);
  if (!s) return false;
  if (action === "approve" && s.kind === "verify") {
    const v = JSON.parse(s.value) as { ok: boolean; qid: string | null; by: string | null; byId: string | null };
    const [cur] = await q<{ qid: string | null }>("SELECT result->>'wikidataId' AS qid FROM rc_contacts WHERE id = $1", [s.contact_id]);
    // Only meaningful if the contact still points at the profile that was judged.
    if (cur && cur.qid === v.qid) await applyVerification(s.contact_id, v.ok, { id: v.byId, name: v.by });
  } else if (action === "approve" && s.kind === "agent") {
    const raw = (override?.trim() ? override : s.value).trim();
    let rep: Record<string, unknown>;
    try { rep = JSON.parse(raw); if (typeof rep !== "object" || !rep) throw 0; }
    catch { rep = { agent: raw.slice(0, 160), agency: null, website: null, officePhone: null, businessEmail: null, fifaLicensed: null, sources: [], asOf: null }; }
    delete rep.confidence;
    await q("UPDATE rc_contacts SET representation = $2, rep_checked_at = now() WHERE id = $1", [s.contact_id, JSON.stringify({ ...rep, origin: "admin", checkedAt: new Date().toISOString() })]);
    await q("UPDATE rc_suggestions SET status = 'rejected', resolved_at = now() WHERE contact_id = $1 AND kind = 'agent' AND status = 'open' AND id <> $2", [s.contact_id, sid]);
  } else if (action === "approve" && s.kind !== "note") {
    const value = (override?.trim() ? override : s.value).trim().slice(0, s.kind === "name" ? 120 : 80);
    // An approved club report also becomes the displayed club (team correction) until API-Football records a newer transfer.
    const [row] = s.kind === "name"
      ? await q<ContactRow>("UPDATE rc_contacts SET name = $2 WHERE id = $1 RETURNING *", [s.contact_id, value])
      : await q<ContactRow>(
          // Only players get a displayed-club correction; for others (coach, director…) the text stays a matching hint.
          `UPDATE rc_contacts SET club = $2,
             club_override = CASE WHEN COALESCE(result->>'profile', 'unknown') IN ('player','ex_player','unknown') AND COALESCE(role, 'unknown') IN ('player','unknown','other') THEN $3::jsonb ELSE club_override END
           WHERE id = $1 RETURNING *`,
          [s.contact_id, value, JSON.stringify(parseOverride(value, "retour utilisateur"))]);
    if (row) await classifyAndStore([row], true).catch(() => undefined);
    await q("UPDATE rc_suggestions SET status = 'rejected', resolved_at = now() WHERE contact_id = $1 AND kind = $2 AND status = 'open' AND id <> $3", [s.contact_id, s.kind, sid]);
  }
  await q("UPDATE rc_suggestions SET status = $2, resolved_at = now() WHERE id = $1", [sid, action === "approve" ? "approved" : "rejected"]);
  return true;
}
