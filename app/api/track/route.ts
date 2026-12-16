import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { client, logEvent } from "@/lib/events";
import { ok } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Anonymous landing-page hits from a browser (one per truncated IP per hour). */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  try { if (!origin || new URL(origin).host !== req.headers.get("host")) return ok({ ok: true }); } catch { return ok({ ok: true }); }
  const { ip } = client(req);
  const [r] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_events WHERE kind = 'landing' AND ip IS NOT DISTINCT FROM $1 AND created_at > now() - interval '1 hour'", [ip]);
  if (!r?.n) await logEvent(req, null, "landing");
  return ok({ ok: true });
}
