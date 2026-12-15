import crypto from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { q } from "./db";
import { client, logEvent } from "./events";
import { jsonError } from "./server";

export const DEVICE_COOKIE = "rc_dev";
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const maxDevices = () => { const n = Number(process.env.DEVICE_MAX ?? 2); return Number.isFinite(n) && n > 0 ? n : 2; };

export type DeviceCheck = { status: "ok" | "pending" | "blocked"; setCookie: string | null };

/**
 * Each private link works on a limited number of devices (DEVICE_MAX, default 2). The first ones are
 * accepted automatically; a further device waits for the admin. A forwarded link is therefore useless.
 */
export async function checkDevice(req: NextRequest, agentId: string): Promise<DeviceCheck> {
  let raw = req.cookies.get(DEVICE_COOKIE)?.value ?? "";
  let setCookie: string | null = null;
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(raw)) { raw = crypto.randomBytes(24).toString("base64url"); setCookie = raw; }
  const h = sha(raw);
  const { ip, ua } = client(req);
  const [known] = await q<{ id: string; status: DeviceCheck["status"] }>("UPDATE rc_devices SET last_seen = now(), ip = $3 WHERE agent_id = $1 AND device_hash = $2 RETURNING id, status", [agentId, h, ip]);
  if (known) return { status: known.status, setCookie };
  const [{ n }] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_devices WHERE agent_id = $1 AND status = 'ok'", [agentId]);
  const status = n < maxDevices() ? "ok" : "pending";
  await q("INSERT INTO rc_devices (id, agent_id, device_hash, label, ip, status) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [crypto.randomUUID(), agentId, h, ua, ip, status]);
  await logEvent(req, agentId, status === "ok" ? "device_new" : "device_pending");
  return { status, setCookie };
}

export function withDeviceCookie<T extends NextResponse>(res: T, d: DeviceCheck): T {
  if (d.setCookie) res.cookies.set(DEVICE_COOKIE, d.setCookie, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 400 });
  return res;
}

export function deviceRefusal(d: DeviceCheck) {
  return withDeviceCookie(
    jsonError(d.status === "blocked" ? "Cet appareil n'est pas autorisé." : "Nouvel appareil : en attente de validation par l'administrateur. Réessayez après validation.", 403),
    d,
  );
}
