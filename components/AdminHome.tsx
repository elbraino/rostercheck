"use client";

import { useCallback, useEffect, useState } from "react";
import type { AgentPlan } from "@/lib/types";
import { api } from "./adminApi";

type AgentItem = { id: string; name: string; email: string | null; token: string; lastViewAt: string | null; total: number; players: number; pending: number; plan: AgentPlan };

export function AdminTopbar({ title }: { title?: string }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand"><span className="brand-mark" /> <a href="/admin" style={{ color: "#fff", textDecoration: "none" }}>Mercato.help</a> <small>back office{title ? ` · ${title}` : ""}</small></div>
        <button className="plan" style={{ background: "transparent", cursor: "pointer" }} onClick={async () => { await fetch("/api/admin/login", { method: "DELETE" }); location.href = "/admin"; }}>Déconnexion</button>
      </div>
    </header>
  );
}

export function planBadge(p: AgentPlan) {
  if (p.plan === "full") return <span className="pill under_contract">Complet{p.fullUntil && new Date(p.fullUntil).getFullYear() < 2100 ? ` → ${new Date(p.fullUntil).toLocaleDateString("fr-FR")}` : ""}</span>;
  if (p.plan === "quota") return <span className="pill player_no_tm">Pack · {p.visible}/{p.total}</span>;
  return <span className="pill unknown">Essai · {p.visible}/{p.total}</span>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <main className="wrap" style={{ maxWidth: 440 }}>
      <section className="card">
        <h2>Back office</h2>
        <form onSubmit={async (e) => { e.preventDefault(); setErr(null); try { await api("/api/admin/login", { method: "POST", json: { token } }); onDone(); } catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); } }}>
          <input className="field" type="password" autoComplete="current-password" placeholder="Clé d'administration" value={token} onChange={(e) => setToken(e.target.value)} />
          <button className="btn" style={{ marginTop: 10, width: "100%" }} disabled={token.length < 8}>Se connecter</button>
          {err && <div className="err">{err}</div>}
        </form>
      </section>
    </main>
  );
}

export default function AdminHome() {
  const [agents, setAgents] = useState<AgentItem[] | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/agents", { cache: "no-store" });
    if (res.status === 401) return setNeedLogin(true);
    const d = await res.json();
    if (!res.ok) return setErr(d.error ?? "Erreur");
    setNeedLogin(false);
    setAgents(d.agents);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (needLogin) return <Login onDone={() => void load()} />;

  return (
    <>
      <AdminTopbar />
      <main className="wrap">
        <section className="card">
          <h2>Nouvel agent</h2>
          <form className="row" onSubmit={async (e) => {
            e.preventDefault(); setErr(null);
            try { const { id } = await api<{ id: string }>("/api/admin/agents", { method: "POST", json: { name, email } }); location.href = `/admin/agents/${id}`; }
            catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); }
          }}>
            <input className="field" style={{ flex: 2 }} placeholder="Nom de l'agent ou de l'agence" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="field" style={{ flex: 2 }} placeholder="E-mail (optionnel)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn" disabled={!name.trim()}>Créer</button>
          </form>
          {err && <div className="err">{err}</div>}
        </section>

        <section className="card">
          <h2>Agents</h2>
          {!agents ? <p className="sub">Chargement…</p> : agents.length === 0 ? <p className="sub">Aucun agent pour l'instant.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Agent</th><th>Contacts</th><th>Joueurs</th><th>Accès</th><th className="hide-sm">Dernière visite</th></tr></thead>
                <tbody>
                  {agents.map((a) => (
                    <tr key={a.id}>
                      <td className="who"><a href={`/admin/agents/${a.id}`}>{a.name}</a>{a.email && <div className="sub">{a.email}</div>}</td>
                      <td data-label="Contacts" className="mono">{a.total}{a.pending ? <span className="sub"> ({a.pending} à classer)</span> : null}</td>
                      <td data-label="Joueurs" className="mono">{a.players}</td>
                      <td data-label="Accès">{planBadge(a.plan)}</td>
                      <td className="hide-sm sub mono">{a.lastViewAt ? new Date(a.lastViewAt).toLocaleString("fr-FR") : "jamais"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
