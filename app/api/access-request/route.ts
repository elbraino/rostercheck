import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { client, logEvent } from "@/lib/events";
import { jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");

/** Public "request access" form from the landing page. Lands in the admin queue; nothing is granted automatically. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const b = await readJson<Record<string, unknown>>(req);
  if (!b) return jsonError("Requête invalide.", 400);
  if (clean(b.website, 50)) return ok({ ok: true }); // honeypot: bots fill every field
  const name = clean(b.name, 100);
  const org = clean(b.org, 120);
  const phone = clean(b.phone, 30);
  const email = clean(b.email, 160).toLowerCase();
  const referrer = clean(b.referrer, 100);
  const message = clean(b.message, 500);
  if (name.length < 2) return jsonError("Indiquez votre nom.", 400);
  if (!phone && !email) return jsonError("Indiquez un numéro ou un e-mail pour qu'on vous réponde.", 400);
  if (phone && !/^\+?[0-9 ().-]{6,30}$/.test(phone)) return jsonError("Numéro invalide (format international, ex. +212 6…).", 400);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return jsonError("E-mail invalide.", 400);
  const { ip, ua } = client(req);
  const [lim] = await q<{ mine: number; open: number }>(
    `SELECT COUNT(*) FILTER (WHERE ip IS NOT DISTINCT FROM $1 AND created_at > now() - interval '1 day')::int AS mine,
            COUNT(*) FILTER (WHERE status = 'open')::int AS open FROM rc_access_requests`, [ip]);
  if ((lim?.mine ?? 0) >= 3) return ok({ ok: true }); // already received; don't tell spammers
  if ((lim?.open ?? 0) >= 300) return jsonError("Trop de demandes en attente, réessayez plus tard.", 429);
  await q("INSERT INTO rc_access_requests (id, name, org, phone, email, referrer, message, ip, ua) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [crypto.randomUUID(), name, org || null, phone || null, email || null, referrer || null, message || null, ip, ua]);
  await logEvent(req, null, "access_request", null, `${name}${org ? ` · ${org}` : ""}`);
  return ok({ ok: true });
}
