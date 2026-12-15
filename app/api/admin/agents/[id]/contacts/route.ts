import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { IMPORT_MAX, importContacts, type ImportIn } from "@/lib/importContacts";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Legacy path: import into the shared book (agent id only recorded as importer). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ contacts?: ImportIn[] }>(req);
  if (!Array.isArray(b?.contacts) || !b.contacts.length) return jsonError("Aucun contact.", 400);
  if (b.contacts.length > IMPORT_MAX) return jsonError(`Maximum ${IMPORT_MAX} contacts par import.`, 400);
  const [agent] = await q("SELECT id FROM rc_agents WHERE id = $1", [id]);
  if (!agent) return jsonError("Introuvable.", 404);
  return ok(await importContacts(b.contacts, id));
}
