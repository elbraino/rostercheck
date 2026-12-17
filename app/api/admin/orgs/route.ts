import { type NextRequest } from "next/server";
import { extractOrgs } from "@/lib/orgextract";
import { jsonError, guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Read club / function from book labels with the AI, one batch (?limit= max 40). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try { return ok(await extractOrgs(Number(req.nextUrl.searchParams.get("limit")) || 30)); }
  catch (e) { return jsonError(e instanceof Error ? e.message : "Erreur", 502); }
}
