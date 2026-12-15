import { type NextRequest } from "next/server";
import { BATCH, classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Classify up to BATCH contacts of the shared book. { ids, force } */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ ids?: string[]; force?: boolean }>(req);
  const ids = (b?.ids ?? []).filter((x) => typeof x === "string" && isUuid(x)).slice(0, BATCH);
  if (!ids.length) return jsonError("Aucun contact.", 400);
  const rows = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = ANY($1::uuid[])", [ids]);
  return ok(await classifyAndStore(rows, Boolean(b?.force)));
}
