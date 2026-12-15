import type { NextRequest } from "next/server";
import { q } from "./db";

export type EventKind = "reveal" | "reveal_blocked" | "device_new" | "device_pending" | "view" | "redeem_ok" | "redeem_fail" | "call" | "whatsapp" | "email" | "transfermarkt" | "report" | "suggest" | "invalid_link";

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

/** One "view" per user per 10 minutes (page reloads are not new visits). */
export async function logView(req: NextRequest, agentId: string): Promise<void> {
  const [r] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_events WHERE agent_id = $1 AND kind = 'view' AND created_at > now() - interval '10 minutes'", [agentId]);
  if (!r?.n) await logEvent(req, agentId, "view");
}
