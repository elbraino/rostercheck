import { assignClubs } from "./clubs";
import { freshNews } from "./news";
import { allocateUnlocks, planOf } from "./access";
import type { ContactRow } from "./contacts";
import { q } from "./db";
import type { AgentView } from "./types";
import { aiEnabled } from "./ai";

/** "+33 6 •• •• •• 12": enough to recognise a number, not to use it. Full numbers come from /reveal, logged and rate-limited. */
export const maskPhone = (p: string) => { const d = p.replace(/[^\d+]/g, ""); return d.length > 6 ? `${d.slice(0, d.startsWith("+") ? 4 : 3)} •• •• •• ${d.slice(-2)}` : "•• ••"; };
const maskEmail = (e: string) => { const [u, dom] = e.split("@"); return `${u.slice(0, 1)}•••@${dom ?? ""}`; };

export async function loadAgentView(token: string): Promise<AgentView | null> {
  const [agent] = await q<{ id: string; name: string; quota_extra: number; full_until: Date | null; team: boolean; hide_agents: boolean; show_news: boolean }>(
    "UPDATE rc_agents SET last_view_at = now() WHERE token = $1 RETURNING id, name, quota_extra, full_until, team, hide_agents, show_news",
    [token],
  );
  if (!agent) return null;
  // Restricted ("équipe") contacts exist only for team members: no trial, no lock teaser.
  const fullNow = agent.team;
  // Agent contacts: only "Complet" and "Équipe" see them (never trial/pack, never "Complet sans agents").
  const isFull = agent.team || (agent.full_until !== null && agent.full_until.getTime() > Date.now());
  const hideAgents = agent.hide_agents || !isFull;
  const total = (await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_contacts c WHERE ($1 OR NOT c.private) AND NOT ($2 AND (COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent'))", [fullNow, hideAgents]))[0].n;
  const plan = planOf(agent, total);
  if (plan.plan !== "full" && plan.plan !== "team") await allocateUnlocks(agent.id, plan.visible, true);
  const rows = await q<ContactRow>(
    `SELECT c.*, EXISTS (SELECT 1 FROM rc_unlocks u WHERE u.agent_id = $1 AND u.contact_id = c.id) AS unlocked
     FROM rc_contacts c WHERE ($2 OR NOT c.private) AND NOT ($3 AND (COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent')) ORDER BY c.created_at, c.name`,
    [agent.id, fullNow, hideAgents],
  );
  const orgs = assignClubs(rows.map((r) => ({ id: r.id, name: r.name, label: r.label, club: r.club, orgAi: r.org_ai, result: r.result })));
  return {
    agent: { name: agent.name },
    plan,
    salesContact: process.env.SALES_CONTACT ?? null,
    contacts: rows.map((r) => {
      const org = orgs.get(r.id) ?? null;
      const open = plan.plan === "full" || plan.plan === "team" || r.unlocked;
      return { id: r.id, name: r.name, role: r.role, label: open ? r.label : null, phones: [], emails: [], masked: open ? { phones: r.phones.map(maskPhone), emails: r.emails.map(maskEmail) } : null, locked: !open && r.result !== null, result: open ? r.result : null, enrichment: open && aiEnabled() ? r.enrichment : null, representation: open ? r.representation : null, verified: open && r.verified ? { ok: r.verified.ok, qid: r.verified.qid, by: r.verified.by, at: r.verified.at } : null, news: open && agent.show_news ? freshNews(r.news) : null, org: open ? org : null };
    }),
  };
}

