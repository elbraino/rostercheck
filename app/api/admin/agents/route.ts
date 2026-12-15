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
  const rows = await q<{ id: string; name: string; email: string | null; token: string; quota_extra: number; full_until: Date | null; created_at: Date; last_view_at: Date | null; total: number; players: number; pending: number }>(
    `SELECT a.*, 
       (SELECT COUNT(*)::int FROM rc_contacts c WHERE c.agent_id = a.id) AS total,
       (SELECT COUNT(*)::int FROM rc_contacts c WHERE c.agent_id = a.id AND c.result->>'category' IN ('tm_profile','player_no_tm')) AS players,
       (SELECT COUNT(*)::int FROM rc_contacts c WHERE c.agent_id = a.id AND c.result IS NULL) AS pending
     FROM rc_agents a ORDER BY a.created_at DESC`,
  );
  return ok({ agents: rows.map((a) => ({ id: a.id, name: a.name, email: a.email, token: a.token, createdAt: a.created_at, lastViewAt: a.last_view_at, total: a.total, players: a.players, pending: a.pending, plan: planOf(a, a.total) })) });
}

export async function POST(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const b = await readJson<{ name?: string; email?: string }>(req);
  const name = b?.name?.trim().slice(0, 120);
  if (!name) return jsonError("Nom requis.", 400);
  const email = b?.email?.trim().slice(0, 200) || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return jsonError("E-mail invalide.", 400);
  const id = crypto.randomUUID();
  await q("INSERT INTO rc_agents (id, name, email, token) VALUES ($1,$2,$3,$4)", [id, name, email, newAgentToken()]);
  return ok({ id });
}
