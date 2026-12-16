import crypto from "node:crypto";
import { q, tx } from "./db";
import type { AgentPlan } from "./types";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
export const ADMIN_COOKIE = "rc_admin";
const ADMIN_TTL_S = 60 * 60 * 12;

export function trialLimit(): number {
  const n = Number(process.env.TRIAL_LIMIT ?? 5);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 5;
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (>= 32 chars)");
  return s;
}

const hmac = (v: string) => crypto.createHmac("sha256", secret()).update(v).digest("base64url");

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/* ---------- admin auth ---------- */

export function checkAdminToken(given: string): boolean {
  const token = process.env.ADMIN_TOKEN;
  return Boolean(token && token.length >= 24 && safeEqual(given, token));
}

export function adminCookieValue(): { value: string; maxAge: number } {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_TTL_S;
  return { value: `${exp}.${hmac(`admin:${exp}`)}`, maxAge: ADMIN_TTL_S };
}

export function isAdmin(headers: Headers, cookie: string | undefined): boolean {
  const bearer = headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (bearer && checkAdminToken(bearer)) return true;
  if (!cookie) return false;
  const [exp, sig] = cookie.split(".");
  if (!exp || !sig || Number(exp) * 1000 < Date.now()) return false;
  return safeEqual(sig, hmac(`admin:${exp}`));
}

/* ---------- agents ---------- */

export function newAgentToken(): string {
  return crypto.randomBytes(18).toString("base64url"); // 24 chars, 144 bits
}

export function validToken(t: string): boolean {
  return /^[A-Za-z0-9_-]{24}$/.test(t);
}

type AgentRow = { id: string; name: string; quota_extra: number; full_until: Date | null; team?: boolean };

export function planOf(agent: AgentRow, total: number): AgentPlan {
  if (agent.team) return { plan: "team", visible: total, total, fullUntil: null };
  const fullActive = agent.full_until !== null && agent.full_until.getTime() > Date.now();
  if (fullActive) return { plan: "full", visible: total, total, fullUntil: agent.full_until!.toISOString() };
  const allowance = trialLimit() + agent.quota_extra;
  return { plan: agent.quota_extra > 0 ? "quota" : "trial", visible: Math.min(total, allowance), total, fullUntil: null };
}

const CATEGORY_PRIORITY = `CASE result->>'category' WHEN 'tm_profile' THEN 0 WHEN 'player_no_tm' THEN 1 WHEN 'ambiguous' THEN 2 WHEN 'not_found' THEN 3 ELSE 4 END`;

/**
 * Make sure `allowance` contacts are flagged unlocked. Flags are sticky, so what an agent
 * has seen stays visible; new unlocks go to classified players first (best value shown first).
 */
export async function allocateUnlocks(agentId: string, allowance: number, hideAgents = false): Promise<void> {
  await tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`agent:${agentId}`]);
    const { rows } = await c.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_unlocks WHERE agent_id = $1", [agentId]);
    const missing = allowance - rows[0].n;
    if (missing <= 0) return;
    await c.query(
      `INSERT INTO rc_unlocks (agent_id, contact_id)
         SELECT $1, c.id FROM rc_contacts c
         WHERE c.result IS NOT NULL AND NOT c.private AND NOT ($3::boolean AND (COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent')) AND NOT EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $1 AND u.contact_id = c.id)
         ORDER BY ${CATEGORY_PRIORITY.replace(/result/g, "c.result")}, c.created_at LIMIT $2
       ON CONFLICT DO NOTHING`,
      [agentId, missing, hideAgents],
    );
  });
}

/* ---------- codes ---------- */

export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^RC/, "");
}

export function hashCode(code: string): string {
  return crypto.createHash("sha256").update(`rc:${normalizeCode(code)}`).digest("hex");
}

export function generateCode(): string {
  const chars = Array.from(crypto.randomBytes(16), (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `RC-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

export async function createCode(opts: { kind: "quota" | "full"; quota?: number | null; days?: number | null; agentId?: string | null; label?: string | null }) {
  if (opts.kind === "quota" && !(opts.quota && opts.quota > 0 && opts.quota <= 100000)) throw new Error("Pack : nombre de contacts > 0 requis.");
  if (opts.kind === "full" && opts.days !== null && opts.days !== undefined && !(opts.days > 0 && opts.days <= 3650)) throw new Error("Durée invalide.");
  const code = generateCode();
  const id = crypto.randomUUID();
  await q(
    "INSERT INTO rc_codes (id, code_hash, code_hint, kind, quota, days, agent_id, label) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [id, hashCode(code), code.slice(-4), opts.kind, opts.kind === "quota" ? opts.quota : null, opts.kind === "full" ? opts.days ?? null : null, opts.agentId ?? null, opts.label ?? null],
  );
  return { id, code, kind: opts.kind, quota: opts.kind === "quota" ? opts.quota : null, days: opts.kind === "full" ? opts.days ?? null : null };
}

export class RedeemError extends Error {}

/** Single-use code. Pack adds N visible contacts; full opens everything for `days` (null = no end). */
export async function redeem(agentId: string, rawCode: string): Promise<void> {
  const rateKey = `agent:${agentId}`;
  const recent = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_redeem_attempts WHERE key = $1 AND created_at > now() - interval '1 hour'", [rateKey]);
  if ((recent[0]?.n ?? 0) >= 10) throw new RedeemError("Trop de tentatives. Réessayez dans une heure.");
  await q("INSERT INTO rc_redeem_attempts (key) VALUES ($1)", [rateKey]);

  await tx(async (c) => {
    const code = (await c.query<{ id: string; kind: "quota" | "full"; quota: number | null; days: number | null; agent_id: string | null; redeemed_by: string | null; revoked: boolean }>(
      "SELECT id, kind, quota, days, agent_id, redeemed_by, revoked FROM rc_codes WHERE code_hash = $1 FOR UPDATE",
      [hashCode(rawCode)],
    )).rows[0];
    if (!code || code.revoked) throw new RedeemError("Code invalide.");
    if (code.agent_id && code.agent_id !== agentId) throw new RedeemError("Ce code n'est pas valable pour ce compte.");
    if (code.redeemed_by) throw new RedeemError("Ce code a déjà été utilisé.");
    await c.query("UPDATE rc_codes SET redeemed_by = $2, redeemed_at = now() WHERE id = $1", [code.id, agentId]);
    if (code.kind === "quota") {
      await c.query("UPDATE rc_agents SET quota_extra = quota_extra + $2 WHERE id = $1", [agentId, code.quota ?? 0]);
    } else {
      // Extend from the later of now / current end. No duration = 100 years.
      await c.query(
        `UPDATE rc_agents SET full_until = GREATEST(COALESCE(full_until, now()), now()) + make_interval(days => $2::int) WHERE id = $1`,
        [agentId, code.days ?? 36500],
      );
    }
  });
}
