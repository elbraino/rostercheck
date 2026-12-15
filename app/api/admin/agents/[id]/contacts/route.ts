import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { q, tx } from "@/lib/db";
import { cacheKey } from "@/lib/normalize";
import { cleanName, detectRole } from "@/lib/roles";
import { cleanEmails, cleanPhones } from "@/lib/contactInfo";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type In = { name?: unknown; label?: unknown; birthYear?: unknown; club?: unknown; nationality?: unknown; phones?: unknown; emails?: unknown; private?: unknown };
const MAX = 5000;

/**
 * Bulk add contacts (parsed in the browser). A contact already present (same name + birth year)
 * is not duplicated: its phones and e-mails are merged into the existing row.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ contacts?: In[] }>(req);
  if (!Array.isArray(b?.contacts) || !b.contacts.length) return jsonError("Aucun contact.", 400);
  if (b.contacts.length > MAX) return jsonError(`Maximum ${MAX} contacts par import.`, 400);
  const [agent] = await q("SELECT id FROM rc_agents WHERE id = $1", [id]);
  if (!agent) return jsonError("Introuvable.", 404);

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
  return ok({ added: inserts.length, merged: merges.size, skipped: b.contacts.length - inserts.length, ids: inserts.map((r) => r.id) });
}
