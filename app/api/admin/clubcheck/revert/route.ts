import { type NextRequest } from "next/server";
import { tmBacked, type ClubCheck } from "@/lib/clubcheck";
import { classifyAndStore, type ContactRow } from "@/lib/contacts";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Undo web club checks not backed by Transfermarkt: re-classify those players from their sourced data (15 per call). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const rows = (await q<ContactRow>(
    "SELECT * FROM rc_contacts WHERE club_check IS NOT NULL AND result->'sources' ? 'web' ORDER BY id",
  )).filter((r) => !tmBacked(r.club_check as ClubCheck));
  const batch = rows.slice(0, 15);
  const res = await classifyAndStore(batch, false);
  return ok({ ...res, remaining: rows.length - batch.length });
}
