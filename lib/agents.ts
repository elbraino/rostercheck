import crypto from "node:crypto";
import { newAgentToken } from "./access";

export type AccessLevel = "trial" | "full" | "full_noagent" | "team";

/** Inserts a user with the given access level; returns its id and private link token. */
export async function insertAgent(db: { query: (sql: string, params: unknown[]) => Promise<unknown> }, a: { name: string; email: string | null; access?: AccessLevel; quota?: number }): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const token = newAgentToken();
  const full = a.access === "full" || a.access === "full_noagent";
  await db.query("INSERT INTO rc_agents (id, name, email, token, team, full_until, quota_extra, hide_agents) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [id, a.name, a.email, token, a.access === "team", full ? new Date("2200-01-01") : null, Math.max(0, Math.min(100000, Number(a.quota) || 0)), a.access === "full_noagent"]);
  return { id, token };
}
