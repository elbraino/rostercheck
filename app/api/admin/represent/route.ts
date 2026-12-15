import { type NextRequest } from "next/server";
import { pickPlayers, processRepresentation } from "@/lib/represent";
import { guardAdmin, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Run the representative lookup now on the next players (max 5 per call). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ limit?: number }>(req);
  const players = await pickPlayers(Math.min(Math.max(Number(b?.limit) || 4, 1), 5));
  const results = await Promise.all(players.map(async (c) => ({ name: c.name, result: await processRepresentation(c) })));
  return ok({ results });
}
