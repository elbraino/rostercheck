import crypto from "node:crypto";
import { q, tx } from "./db";
import { cacheKey } from "./normalize";
import { cleanName, detectRole } from "./roles";
import { cleanEmails, cleanPhones } from "./contactInfo";

export type ImportIn = { name?: unknown; label?: unknown; birthYear?: unknown; club?: unknown; nationality?: unknown; phones?: unknown; emails?: unknown; private?: unknown };
export const IMPORT_MAX = 5000;

/**
 * Add contacts to the shared book. A contact already present (same name + birth year) is not
 * duplicated: its phones and e-mails are merged. `importedBy` only records who brought them in.
 */
export async function importContacts(list: ImportIn[], importedBy: string | null, allPrivate = false) {
  const b = { contacts: list.map((c) => (allPrivate ? { ...c, private: true } : c)) };
  const id = importedBy;
  const existing = new Map((await q<{ id: string; name: string; birth_year: number | null }>("SELECT id, name, birth_year FROM rc_contacts")).map((r) => [cacheKey(r.name, r.birth_year), r.id]));
  const inserts: { id: string; name: string; birthYear: number | null; club: string | null; nationality: string | null; label: string | null; role: string; phones: string[]; emails: string[]; priv: boolean }[] = [];
  const merges = new Map<string, { phones: string[]; emails: string[] }>();
  for (const c of b.contacts) {
    const label = typeof c.label === "string" && c.label.trim() ? c.label.trim().slice(0, 200) : null;
    const name = typeof c.name === "string" && c.name.trim() ? c.name.trim().slice(0, 120) : label ? cleanName(label).name.slice(0, 120) : "";
    if (name.length < 2) continue;
    const by = Number(c.birthYear);
    const birthYear = Number.isInteger(by) && by > 1940 && by < 2020 ? by : null;
    const phones = cleanPhones(c.phones);
    const emails = cleanEmails(c.emails);
    const key = cacheKey(name, birthYear);
    const existingId = existing.get(key);
    if (existingId) {
      if (phones.length || emails.length) {
        const m = merges.get(existingId) ?? { phones: [], emails: [] };
        m.phones.push(...phones);
        m.emails.push(...emails);
        merges.set(existingId, m);
      }
      continue;
    }
    const newId = crypto.randomUUID();
    existing.set(key, newId);
    inserts.push({
      id: newId, name, birthYear,
      club: typeof c.club === "string" && c.club.trim() ? c.club.trim().slice(0, 80) : null,
      nationality: typeof c.nationality === "string" && c.nationality.trim() ? c.nationality.trim().slice(0, 60) : null,
      label, role: detectRole(label ?? name), phones, emails, priv: c.private === true,
    });
  }
  await tx(async (cl) => {
    for (const r of inserts) {
      await cl.query(
        "INSERT INTO rc_contacts (id, agent_id, name, birth_year, club, nationality, label, role, phones, emails, private) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        [r.id, id, r.name, r.birthYear, r.club, r.nationality, r.label, r.role, r.phones, r.emails, r.priv],
      );
    }
    for (const [cid, m] of merges) {
      await cl.query(
        `UPDATE rc_contacts SET
           phones = (SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM unnest(phones || $2::text[]) x),
           emails = (SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM unnest(emails || $3::text[]) x)
         WHERE id = $1`,
        [cid, cleanPhones(m.phones), cleanEmails(m.emails)],
      );
    }
  });
  return ({ added: inserts.length, merged: merges.size, skipped: b.contacts.length - inserts.length, ids: inserts.map((r) => r.id) });
}
