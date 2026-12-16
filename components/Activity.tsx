"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./adminApi";

type Ev = { id: number; kind: string; detail: string | null; duration: number | null; ip: string | null; ua: string | null; at: string; agentId: string | null; agent: string | null; contactId: string | null; contact: string | null };
type Stat = { kind: string; n: number; users: number };

export const EVENT_LABEL: Record<string, string> = {
  view: "Visite", reveal: "Numéro affiché", reveal_blocked: "Limite de numéros atteinte", device_new: "Nouvel appareil", device_pending: "Appareil en attente", call: "Appel", whatsapp: "WhatsApp", email: "E-mail", transfermarkt: "Fiche Transfermarkt",
  redeem_ok: "Code activé", redeem_fail: "Code refusé", report: "Numéro signalé", suggest: "Correction proposée", invalid_link: "Lien invalide", search: "Recherche", filter: "Filtre", landing: "Page d'accueil", terms_accept: "Conditions acceptées", terms_refuse: "Conditions refusées",
};
const ICON: Record<string, string> = { reveal: "🔢", reveal_blocked: "⛔", device_new: "📱", device_pending: "⏳", view: "👁", call: "📞", whatsapp: "💬", email: "✉", transfermarkt: "↗", redeem_ok: "🔓", redeem_fail: "⛔", report: "⚠", suggest: "✎", invalid_link: "⛔", search: "🔍", filter: "⚙", landing: "🏠", terms_accept: "✅", terms_refuse: "🚫" };
const FILTERS = ["", "view", "search", "filter", "reveal", "reveal_blocked", "device_pending", "call", "whatsapp", "transfermarkt", "redeem_ok", "redeem_fail", "report", "suggest", "invalid_link", "landing", "terms_accept", "terms_refuse"];

/** Activity log: who opened the portal, which contacts were called / messaged, codes, reports. */
export function Activity({ agentId, title = "Activité", limit: limit0 = 100 }: { agentId?: string; title?: string; limit?: number }) {
  const [limit, setLimit] = useState(limit0);
  const [evs, setEvs] = useState<Ev[] | null>(null);
  const [stats, setStats] = useState<Stat[]>([]);
  const [kind, setKind] = useState("");
  const load = useCallback(async () => {
    const qs = new URLSearchParams({ limit: String(limit), ...(agentId ? { agentId } : {}), ...(kind ? { kind } : {}) });
    try { const d = await api<{ events: Ev[]; stats: Stat[] }>(`/api/admin/activity?${qs}`); setEvs(d.events); setStats(d.stats); } catch { setEvs([]); }
  }, [agentId, kind, limit]);
  useEffect(() => { void load(); }, [load]);
  const n = (k: string) => stats.find((s) => s.kind === k)?.n ?? 0;

  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <span className="sub">7 derniers jours : {n("view")} visite(s) · {n("call") + n("whatsapp") + n("email")} contact(s) joint(s) · {n("search") + n("filter")} recherche(s) · {n("reveal")} numéro(s) affiché(s) · {n("transfermarkt")} fiche(s) ouverte(s){n("redeem_fail") + n("invalid_link") ? ` · ${n("redeem_fail") + n("invalid_link")} tentative(s) refusée(s)` : ""}</span>
        <span className="spacer" />
        <select className="field" style={{ maxWidth: 200 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          {FILTERS.map((k) => <option key={k} value={k}>{k ? EVENT_LABEL[k] : "Tout"}</option>)}
        </select>
        <button className="btn ghost" onClick={() => void load()}>Actualiser</button>
      </div>
      {!evs ? <p className="sub">Chargement…</p> : evs.length === 0 ? <p className="sub">Aucune activité.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Quand</th>{!agentId && <th>Utilisateur</th>}<th>Action</th><th>Contact / détail</th><th className="hide-sm">Appareil</th></tr></thead>
            <tbody>
              {evs.map((e) => (
                <tr key={e.id}>
                  <td className="mono sub" style={{ whiteSpace: "nowrap" }}>{new Date(e.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  {!agentId && <td className="who">{e.agentId ? <a href={`/admin/agents/${e.agentId}`}>{e.agent}</a> : <span className="sub">—</span>}</td>}
                  <td>{ICON[e.kind] ?? "·"} {EVENT_LABEL[e.kind] ?? e.kind}</td>
                  <td>{e.kind === "view" && e.duration ? <span className="sub">{e.duration < 60 ? "< 1 min" : `${Math.round(e.duration / 60)} min`}</span> : null}{e.contact ?? ""}{e.detail ? <span className="sub mono"> {e.contact ? "· " : ""}{e.detail}</span> : null}</td>
                  <td className="hide-sm sub">{[e.ua, e.ip].filter(Boolean).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {evs.length >= limit && limit < 500 && <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => setLimit(Math.min(500, limit + 150))}>Voir plus</button>}
        </div>
      )}
    </section>
  );
}
