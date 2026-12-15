import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Same action on many contacts: team-only / everyone / delete. */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ ids?: string[]; action?: "private" | "public" | "delete" }>(req);
  const ids = (b?.ids ?? []).filter((x) => typeof x === "string" && isUuid(x)).slice(0, 5000);
  if (!ids.length || !["private", "public", "delete"].includes(b?.action ?? "")) return jsonError("Requête invalide.", 400);
  const rows = b!.action === "delete"
    ? await q("DELETE FROM rc_contacts WHERE id = ANY($1::uuid[]) RETURNING id", [ids])
    : await q("UPDATE rc_contacts SET private = $2 WHERE id = ANY($1::uuid[]) RETURNING id", [ids, b!.action === "private"]);
  return ok({ done: rows.length });
}
