import { type NextRequest } from "next/server";
import { q } from "@/lib/db";
import { client, logEvent } from "@/lib/events";
import { notifyAdmin } from "@/lib/mail";
import { jsonError, ok, readJson, sameOrigin } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
// Local part and domain labels: no leading/trailing or doubled dots, a real TLD.
const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
/** Per truncated IP (/24, /48): generous, since agents often share an office or a mobile carrier range. */
const PER_IP_DAY = 10;

/**
 * Public "request access" form from the landing page. Lands in the admin queue; nothing is granted automatically.
 * A repeat request from the same e-mail updates the open one instead of adding a row.
 * Requests stopped by the anti-bot field or the IP limit are logged in the activity feed, not lost silently.
 */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError("Origine refusée.", 403);
  const b = await readJson<Record<string, unknown>>(req);
  if (!b) return jsonError("Requête invalide.", 400);
  const name = clean(b.name, 100);
  const org = clean(b.org, 120);
  const phone = clean(b.phone, 30);
  const email = clean(b.email, 160).toLowerCase();
  const referrer = clean(b.referrer, 100);
  const message = clean(b.message, 500);
  const who = `${name || "?"}${email ? ` <${email}>` : ""}`;
  if (clean(b.hpw, 50)) { // honeypot: bots fill every field
    await logEvent(req, null, "access_request", null, `bloquée (anti-robot) : ${who}`);
    return ok({ ok: true });
  }
  if (name.length < 2) return jsonError("Indiquez votre nom.", 400);
  if (!email) return jsonError("Indiquez un e-mail pour qu'on vous réponde.", 400);
  if (!EMAIL.test(email)) return jsonError("E-mail invalide.", 400);
  if (phone && !/^\+?[0-9 ().-]{6,30}$/.test(phone)) return jsonError("Numéro invalide (format international, ex. +212 6…).", 400);
  const { ip, ua } = client(req);

  const [existing] = await q<{ id: string }>("SELECT id FROM rc_access_requests WHERE status = 'open' AND lower(email) = $1 ORDER BY created_at DESC LIMIT 1", [email]);
  if (existing) {
    await q(`UPDATE rc_access_requests SET name = $2, org = COALESCE($3, org), phone = COALESCE($4, phone), referrer = COALESCE($5, referrer),
               message = COALESCE($6, message), ip = $7, ua = $8 WHERE id = $1`,
      [existing.id, name, org || null, phone || null, referrer || null, message || null, ip, ua]);
    await logEvent(req, null, "access_request", null, `mise à jour : ${who}`);
    return ok({ ok: true });
  }

  const [lim] = await q<{ mine: number; open: number }>(
    `SELECT COUNT(*) FILTER (WHERE $1::text IS NOT NULL AND ip = $1 AND created_at > now() - interval '1 day')::int AS mine,
            COUNT(*) FILTER (WHERE status = 'open')::int AS open FROM rc_access_requests`, [ip]);
  if ((lim?.mine ?? 0) >= PER_IP_DAY) {
    await logEvent(req, null, "access_request", null, `bloquée (limite IP) : ${who}`);
    return jsonError("Trop de demandes depuis ce réseau aujourd'hui. Écrivez-nous par e-mail.", 429);
  }
  if ((lim?.open ?? 0) >= 300) return jsonError("Trop de demandes en attente, réessayez plus tard.", 429);
  await q("INSERT INTO rc_access_requests (id, name, org, phone, email, referrer, message, ip, ua) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [crypto.randomUUID(), name, org || null, phone || null, email, referrer || null, message || null, ip, ua]);
  await logEvent(req, null, "access_request", null, `${name}${org ? ` · ${org}` : ""}`);
  await notifyAdmin(`Nouvelle demande d'accès : ${name}${org ? ` (${org})` : ""}`,
    [`Nom : ${name}`, org && `Agence / club : ${org}`, `E-mail : ${email}`, phone && `Téléphone : ${phone}`, referrer && `Recommandé par : ${referrer}`, message && `Message : ${message}`, "",
      `Accepter ou refuser : ${process.env.APP_URL ?? "https://mercato.help"}/admin`].filter((x) => typeof x === "string").join("\n"));
  return ok({ ok: true });
}
