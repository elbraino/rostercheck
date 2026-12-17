import type { NextRequest } from "next/server";
import { q } from "./db";

export type EventKind = "reveal" | "reveal_blocked" | "device_new" | "device_pending" | "view" | "redeem_ok" | "redeem_fail" | "call" | "whatsapp" | "email" | "transfermarkt" | "report" | "suggest" | "invalid_link" | "search" | "filter" | "landing" | "terms_accept" | "terms_refuse" | "access_request";

/** Truncated IP (IPv4 /24, IPv6 /48) and a short device label: enough to spot sharing, not to track people. */
export function client(req: NextRequest): { ip: string | null; ua: string | null } {
  const raw = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "";
  let ip: string | null = null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(raw)) ip = raw.split(".").slice(0, 3).join(".") + ".0";
  else if (raw.includes(":")) ip = raw.split(":").slice(0, 3).join(":") + "::";
  const u = req.headers.get("user-agent") ?? "";
  const os = /iPhone|iPad/.test(u) ? "iOS" : /Android/.test(u) ? "Android" : /Mac OS/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : /Linux/.test(u) ? "Linux" : u ? "Autre" : "";
  const br = /Edg\//.test(u) ? "Edge" : /CriOS|Chrome\//.test(u) ? "Chrome" : /FxiOS|Firefox\//.test(u) ? "Firefox" : /Safari\//.test(u) ? "Safari" : /curl|python|node/i.test(u) ? "Script" : "";
  return { ip, ua: [os, br].filter(Boolean).join(" · ") || null };
}

export async function logEvent(req: NextRequest, agentId: string | null, kind: EventKind, contactId?: string | null, detail?: string | null): Promise<void> {
  const { ip, ua } = client(req);
  await q("INSERT INTO rc_events (agent_id, kind, contact_id, detail, ip, ua) VALUES ($1,$2,$3,$4,$5,$6)", [agentId, kind, contactId ?? null, detail?.slice(0, 300) ?? null, ip, ua]).catch(() => undefined);
}

/** A visit = one "view" event; a new one starts after 15 minutes without activity (reloads stay in the same visit). */
export async function logView(req: NextRequest, agentId: string): Promise<void> {
  const [r] = await q<{ id: string }>(
    "SELECT id FROM rc_events WHERE agent_id = $1 AND kind = 'view' AND created_at + make_interval(secs => COALESCE(duration_s, 0)) > now() - interval '15 minutes' ORDER BY created_at DESC LIMIT 1", [agentId]);
  if (r) await touchVisit(agentId);
  else await logEvent(req, agentId, "view");
}

/** Heartbeat: extends the current visit's duration (no new row). */
export async function touchVisit(agentId: string): Promise<void> {
  await q(
    `UPDATE rc_events SET duration_s = LEAST(EXTRACT(epoch FROM now() - created_at)::int, 4 * 3600)
     WHERE id = (SELECT id FROM rc_events WHERE agent_id = $1 AND kind = 'view' AND created_at > now() - interval '4 hours' ORDER BY created_at DESC LIMIT 1)`, [agentId]).catch(() => undefined);
}
