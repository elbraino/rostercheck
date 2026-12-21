import { assignClubs } from "@/lib/clubs";
import { freshNews } from "@/lib/news";
import { type NextRequest } from "next/server";
import type { ContactRow } from "@/lib/contacts";
import { aiEnabled } from "@/lib/ai";
import { q } from "@/lib/db";
import { IMPORT_MAX, importContacts, type ImportIn } from "@/lib/importContacts";
import { guardAdmin, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The shared book, as the back office sees it. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const rows = await q<ContactRow & { importer: string | null; unlocks: number }>(
    `SELECT c.*, a.name AS importer, (SELECT COUNT(*)::int FROM rc_unlocks u WHERE u.contact_id = c.id) AS unlocks
     FROM rc_contacts c LEFT JOIN rc_agents a ON a.id = c.agent_id ORDER BY c.created_at, c.name`,
  );
  const orgs = assignClubs(rows.map((c) => ({ id: c.id, name: c.name, label: c.label, club: c.club, orgAi: c.org_ai, result: c.result })));
  return ok({
    ai: aiEnabled(),
    contacts: rows.map((c) => ({ id: c.id, name: c.name, label: c.label, role: c.role, phones: c.phones, emails: c.emails, birthYear: c.birth_year, club: c.club, nationality: c.nationality, pinWikidata: c.pin_wikidata, pinAf: c.pin_af, result: c.result, classifiedAt: c.classified_at, lastError: c.last_error, private: c.private, enrichment: aiEnabled() ? c.enrichment : null, representation: c.representation, clubCheck: c.club_check, clubOverride: c.club_override ?? null, news: freshNews(c.news), org: orgs.get(c.id) ?? null, verified: c.verified, excludedQids: c.excluded_qids, importer: c.importer, unlocks: c.unlocks, createdAt: c.created_at })),
  });
}

/** Import into the shared book: { contacts, private?: boolean } (private = visible to team members only). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ contacts?: ImportIn[]; private?: boolean }>(req);
  if (!Array.isArray(b?.contacts) || !b.contacts.length) return jsonError("Aucun contact.", 400);
  if (b.contacts.length > IMPORT_MAX) return jsonError(`Maximum ${IMPORT_MAX} contacts par import.`, 400);
  return ok(await importContacts(b.contacts, null, b.private === true));
}
