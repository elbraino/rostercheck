import { type NextRequest } from "next/server";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { cleanEmails, cleanPhones } from "@/lib/contactInfo";
import { applyOverride, parseOverride } from "@/lib/override";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ cid: string }> };

/** Edit a contact (hints, pin among homonyms → re-classify; phones/e-mails → replaced as given; clubOverride: "" or "libre" = free, null = remove). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { cid } = await params;
  if (!isUuid(cid)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ name?: string; birthYear?: number | null; club?: string | null; pinWikidataId?: string | null; pinApiFootballId?: number | null; phones?: string[]; emails?: string[]; enrichment?: Record<string, unknown> | null; private?: boolean; clubOverride?: string | null }>(req);
  if (!b) return jsonError("Requête invalide.", 400);
  const sets: string[] = [];
  const vals: unknown[] = [cid];
  const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (typeof b.name === "string" && b.name.trim()) add("name", b.name.trim().slice(0, 120));
  if (b.birthYear !== undefined) add("birth_year", b.birthYear && Number(b.birthYear) > 1940 && Number(b.birthYear) < 2020 ? Number(b.birthYear) : null);
  if (b.club !== undefined) add("club", b.club ? String(b.club).slice(0, 80) : null);
  if (b.pinWikidataId !== undefined) {
    if (b.pinWikidataId !== null && !/^Q\d{1,12}$/.test(b.pinWikidataId)) return jsonError("Identifiant invalide.", 400);
    add("pin_wikidata", b.pinWikidataId);
  }
  if (b.pinApiFootballId !== undefined) add("pin_af", b.pinApiFootballId ? Number(b.pinApiFootballId) : null);
  const identityChanged = sets.length > 0;
  if (Array.isArray(b.phones)) add("phones", cleanPhones(b.phones));
  if (Array.isArray(b.emails)) add("emails", cleanEmails(b.emails));
  if (typeof b.private === "boolean") add("private", b.private);
  // Team correction of the current club: shown at once; removing it re-checks the automatic club.
  if (b.clubOverride !== undefined && !sets.length) {
    if (b.clubOverride === null) {
      const [row] = await q<ContactRow>("UPDATE rc_contacts SET club_override = NULL WHERE id = $1 RETURNING *", [cid]);
      if (!row) return jsonError("Introuvable.", 404);
      await classifyAndStore([row], true);
    } else {
      const ov = parseOverride(String(b.clubOverride), "admin");
      const [row] = await q<ContactRow>("UPDATE rc_contacts SET club_override = $2 WHERE id = $1 RETURNING *", [cid, JSON.stringify(ov)]);
      if (!row) return jsonError("Introuvable.", 404);
      // Dated now, so it holds over the stored result (whose last transfer is older by definition).
      if (row.result) await q("UPDATE rc_contacts SET result = $2 WHERE id = $1", [cid, JSON.stringify(applyOverride(row.result, ov))]);
    }
    const [fresh] = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = $1", [cid]);
    return ok({ ok: true, result: fresh.result });
  }
  if (b.enrichment !== undefined) add("enrichment", b.enrichment ? JSON.stringify({ ...b.enrichment, checkedAt: new Date().toISOString() }) : null);
  if (!sets.length) return jsonError("Rien à modifier.", 400);
  const [row] = await q<ContactRow>(`UPDATE rc_contacts SET ${sets.join(", ")} WHERE id = $1 RETURNING *`, vals);
  if (!row) return jsonError("Introuvable.", 404);
  if (!identityChanged) return ok({ ok: true, phones: row.phones, emails: row.emails });
  const res = await classifyAndStore([row], true);
  const [fresh] = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = $1", [cid]);
  return ok({ ...res, result: fresh.result, lastError: fresh.last_error });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { cid } = await params;
  if (!isUuid(cid)) return jsonError("Introuvable.", 404);
  const rows = await q("DELETE FROM rc_contacts WHERE id = $1 RETURNING id", [cid]);
  return rows.length ? ok({ ok: true }) : jsonError("Introuvable.", 404);
}
