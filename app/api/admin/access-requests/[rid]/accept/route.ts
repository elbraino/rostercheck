import { type NextRequest } from "next/server";
import { tx } from "@/lib/db";
import { insertAgent, type AccessLevel } from "@/lib/agents";
import { guardAdmin, isUuid, jsonError, ok, readJson } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LEVELS: AccessLevel[] = ["trial", "full", "full_noagent", "team"];

/**
 * Accepts a request in one transaction: creates the user (or reuses the one already made for this
 * request, or an existing user with the same e-mail) and marks the request accepted.
 * Safe to retry: a second call returns the same user.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ rid: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { rid } = await params;
  if (!isUuid(rid)) return jsonError("Demande introuvable.", 404);
  const b = await readJson<{ access?: AccessLevel }>(req);
  const access = b?.access && LEVELS.includes(b.access) ? b.access : "trial";
  try {
    const out = await tx(async (db) => {
      const { rows: [r] } = await db.query<{ id: string; name: string; org: string | null; email: string | null; status: string; agent_id: string | null }>(
        "SELECT id, name, org, email, status, agent_id FROM rc_access_requests WHERE id = $1 FOR UPDATE", [rid]);
      if (!r) throw new Error("404");
      if (r.status === "refused") throw new Error("refused");
      if (r.agent_id) {
        const { rows: [a] } = await db.query<{ id: string; token: string }>("SELECT id, token FROM rc_agents WHERE id = $1", [r.agent_id]);
        if (a) {
          await db.query("UPDATE rc_access_requests SET status = 'accepted', resolved_at = COALESCE(resolved_at, now()) WHERE id = $1", [rid]);
          return { id: a.id, token: a.token, existing: true };
        }
      }
      let agent: { id: string; token: string; existing: boolean } | null = null;
      if (r.email) {
        const { rows: [a] } = await db.query<{ id: string; token: string }>("SELECT id, token FROM rc_agents WHERE lower(email) = lower($1) ORDER BY created_at LIMIT 1", [r.email]);
        if (a) agent = { ...a, existing: true };
      }
      if (!agent) agent = { ...(await insertAgent(db, { name: r.org ? `${r.name} (${r.org})` : r.name, email: r.email, access })), existing: false };
      await db.query("UPDATE rc_access_requests SET status = 'accepted', agent_id = $2, resolved_at = now() WHERE id = $1", [rid, agent.id]);
      return agent;
    });
    return ok(out);
  } catch (e) {
    if (e instanceof Error && e.message === "404") return jsonError("Demande introuvable.", 404);
    if (e instanceof Error && e.message === "refused") return jsonError("Cette demande a été refusée. Rouvrez-la d'abord.", 409);
    throw e;
  }
}
