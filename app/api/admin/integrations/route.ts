import { type NextRequest } from "next/server";
import { afDailyBudget, afUsedToday } from "@/lib/apifootball";
import { guardAdmin, ok } from "@/lib/server";
import { aiEnabled } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Which integrations are configured, with quota / balance. Never returns keys. */
export async function GET(req: NextRequest) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const out: Record<string, unknown> = {};
  const af = process.env.API_FOOTBALL_KEY;
  if (af) {
    try {
      const r = await fetch("https://v3.football.api-sports.io/status", { headers: { "x-apisports-key": af } });
      const d = await r.json();
      const s = d?.response ?? {};
      out.apiFootball = { configured: true, errors: d?.errors, plan: s?.subscription?.plan ?? null, active: s?.subscription?.active ?? null, requestsToday: s?.requests?.current ?? null, limitDay: s?.requests?.limit_day ?? null, usedByAppToday: await afUsedToday().catch(() => null), dailyBudget: afDailyBudget() };
    } catch (e) { out.apiFootball = { configured: true, error: String(e) }; }
  } else out.apiFootball = { configured: false };
  // AI (Unlid) only when switched on (AI_ENABLED=1): no calls to it otherwise.
  const ol = aiEnabled() ? process.env.OSINT_API_KEY : undefined;
  if (ol) {
    const base = (process.env.OSINT_API_URL ?? "https://api.unlid.ai/v1").replace(/\/$/, "");
    try {
      const r = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${ol}` } });
      const d = await r.json();
      const m = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${ol}` } }).then((x) => x.json()).catch(() => null);
      const me = Object.fromEntries(Object.entries(d ?? {}).filter(([k]) => !/key|token|secret/i.test(k)));
      out.osint = { configured: true, status: r.status, balanceUsd: d?.balance_usd ?? null, monthSpendUsd: d?.month_spend_usd ?? null, model: process.env.OSINT_MODEL ?? "glm-5.3-flash-uncensored", me, models: Array.isArray(m?.data) ? m.data.map((x: { id: string }) => x.id) : m };
    } catch (e) { out.osint = { configured: true, error: String(e) }; }
  } else out.osint = { configured: false, enabled: aiEnabled() };
  // ?probe=model1,model2 : which models this key may use (tiny request each).
  const probe = req.nextUrl.searchParams.get("probe");
  if (ol && probe) {
    const base = (process.env.OSINT_API_URL ?? "https://api.unlid.ai/v1").replace(/\/$/, "");
    out.probe = await Promise.all(probe.split(",").slice(0, 8).map(async (model) => {
      try {
        const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${ol}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Say OK" }] }), signal: AbortSignal.timeout(40_000) });
        const t = await r.text();
        return { model, status: r.status, body: t.slice(0, 160) };
      } catch (e) { return { model, error: String(e) }; }
    }));
  }
  return ok(out);
}
