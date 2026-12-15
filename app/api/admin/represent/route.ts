import { type NextRequest } from "next/server";
import type { ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { findRepresentation, isReliable, pickPlayers, processRepresentation } from "@/lib/represent";
import { guardAdmin, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Run the representative lookup now on the next players (max 5 per call). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ limit?: number; dryIds?: string[] }>(req);
  if (b?.dryIds?.length) {
    const rows = await q<ContactRow>("SELECT * FROM rc_contacts WHERE id = ANY($1::uuid[])", [b.dryIds.slice(0, 3)]);
    return ok({ dry: await Promise.all(rows.map(async (c) => { try { const p = await findRepresentation(c); return { name: c.name, p, reliable: isReliable(p) }; } catch (e) { return { name: c.name, error: String(e) }; } })) });
  }
  const players = await pickPlayers(Math.min(Math.max(Number(b?.limit) || 4, 1), 5));
  const results = await Promise.all(players.map(async (c) => ({ name: c.name, result: await processRepresentation(c) })));
  return ok({ results });
}
