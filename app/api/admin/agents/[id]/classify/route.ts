import { type NextRequest } from "next/server";
import { BATCH, classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Classify up to BATCH contacts of this agent. { ids, force } – the admin UI loops over batches. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Introuvable.", 404);
  const b = await readJson<{ ids?: string[]; force?: boolean }>(req);
  const ids = (b?.ids ?? []).filter((x) => typeof x === "string" && isUuid(x)).slice(0, BATCH);
  if (!ids.length) return jsonError("Aucun contact.", 400);
  const rows = await q<ContactRow>("SELECT * FROM rc_contacts WHERE agent_id = $1 AND id = ANY($2::uuid[])", [id, ids]);
  const res = await classifyAndStore(rows, Boolean(b?.force));
  return ok(res);
}
