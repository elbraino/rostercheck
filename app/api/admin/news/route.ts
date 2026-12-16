import { type NextRequest } from "next/server";
import { refreshNews } from "@/lib/news";
import { q } from "@/lib/db";
import { guardAdmin, ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Run the headline refresh now (?limit=, max 25). */
export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  if (req.nextUrl.searchParams.get("recheck") === "1") await q("UPDATE rc_contacts SET news_checked_at = NULL WHERE news IS NOT NULL");
  return ok(await refreshNews(Math.min(Number(req.nextUrl.searchParams.get("limit")) || 10, 25)));
}
