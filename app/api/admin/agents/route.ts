import crypto from "node:crypto";
import { type NextRequest } from "next/server";
import { newAgentToken, planOf } from "@/lib/access";
import { q } from "@/lib/db";
import { guardAdmin, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const [{ pub, all }] = await q<{ pub: number; all: number }>("SELECT COUNT(*) FILTER (WHERE NOT private)::int AS pub, COUNT(*)::int AS all FROM rc_contacts");
  const rows = await q<{ id: string; name: string; email: string | null; token: string; quota_extra: number; full_until: Date | null; team: boolean; created_at: Date; last_view_at: Date | null; unlocked: number; views7: number; contacts7: number }>(
    `SELECT a.*, (SELECT COUNT(*)::int FROM rc_unlocks u WHERE u.agent_id = a.id) AS unlocked,
       (SELECT COUNT(*)::int FROM rc_events e WHERE e.agent_id = a.id AND e.kind = 'view' AND e.created_at > now() - interval '7 days') AS views7,
       (SELECT COUNT(*)::int FROM rc_events e WHERE e.agent_id = a.id AND e.kind IN ('call','whatsapp','email') AND e.created_at > now() - interval '7 days') AS contacts7
     FROM rc_agents a ORDER BY a.created_at DESC`,
  );
  return ok({
    catalog: { total: all, team: all - pub },
    agents: rows.map((a) => ({ id: a.id, name: a.name, email: a.email, token: a.token, createdAt: a.created_at, lastViewAt: a.last_view_at, team: a.team, quotaExtra: a.quota_extra, fullUntil: a.full_until, unlocked: a.unlocked, views7: a.views7, contacts7: a.contacts7, plan: planOf(a, a.team ? all : pub) })),
  });
}

export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ name?: string; email?: string; access?: "trial" | "full" | "team"; quota?: number }>(req);
  const name = b?.name?.trim().slice(0, 120);
  if (!name) return jsonError("Nom requis.", 400);
  const email = b?.email?.trim().slice(0, 200) || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return jsonError("E-mail invalide.", 400);
  const id = crypto.randomUUID();
  await q("INSERT INTO rc_agents (id, name, email, token, team, full_until, quota_extra) VALUES ($1,$2,$3,$4,$5,$6,$7)", [id, name, email, newAgentToken(), b?.access === "team", b?.access === "full" ? new Date("2200-01-01") : null, Math.max(0, Math.min(100000, Number(b?.quota) || 0))]);
  return ok({ id });
}
