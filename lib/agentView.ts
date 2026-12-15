import { allocateUnlocks, planOf } from "./access";
import type { ContactRow } from "./contacts";
import { q } from "./db";
import type { AgentView } from "./types";

export async function loadAgentView(token: string): Promise<AgentView | null> {
  const [agent] = await q<{ id: string; name: string; quota_extra: number; full_until: Date | null }>(
    "UPDATE rc_agents SET last_view_at = now() WHERE token = $1 RETURNING id, name, quota_extra, full_until",
    [token],
  );
  if (!agent) return null;
  const total = (await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM rc_contacts WHERE agent_id = $1", [agent.id]))[0].n;
  const plan = planOf(agent, total);
  if (plan.plan !== "full") await allocateUnlocks(agent.id, plan.visible);
  const rows = await q<ContactRow>("SELECT * FROM rc_contacts WHERE agent_id = $1 ORDER BY created_at, name", [agent.id]);
  return {
    agent: { name: agent.name },
    plan,
    salesContact: process.env.SALES_CONTACT ?? null,
    contacts: rows.map((r) => {
      const open = plan.plan === "full" || r.unlocked;
      return { id: r.id, name: r.name, role: r.role, label: open ? r.label : null, phones: open ? r.phones : [], emails: open ? r.emails : [], locked: !open && r.result !== null, result: open ? r.result : null };
    }),
  };
}

