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

type Report = { contactId: string; phone: string; name: string; label: string | null; reports: number; lastAt: string; by: string[] | null; note: string | null };

type Suggestion = { id: string; contactId: string; source: "agent" | "ia"; kind: "name" | "club" | "note"; value: string; createdAt: string; name: string; label: string | null; club: string | null; by: string | null; sources: string[] | null };
const KIND: Record<Suggestion["kind"], string> = { name: "Nom", club: "Club / fonction", note: "Info" };

function Suggestions() {
  const [list, setList] = useState<Suggestion[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => { try { setList((await api<{ suggestions: Suggestion[] }>("/api/admin/suggestions")).suggestions); } catch { setList([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (!list || list.length === 0) return null;
  const act = async (s: Suggestion, action: "approve" | "reject", edit = false) => {
    let value: string | undefined;
    if (edit) { const v = prompt(`${KIND[s.kind]} pour ${s.name} :`, s.value); if (v === null) return; value = v; }
    setBusy(s.id);
    try { await api(`/api/admin/suggestions/${s.id}`, { method: "POST", json: { action, value } }); } finally { setBusy(null); }
    await load();
  };
  return (
    <section className="card">
      <h2>Propositions de correction ({list.length})</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Contact</th><th>Proposition</th><th>Source</th><th></th></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td className="who">{s.name}{s.label && s.label !== s.name && <div className="sub">{s.label}</div>}</td>
                <td data-label="Proposition"><span className="sub">{KIND[s.kind]} :</span> <b>{s.value}</b></td>
                <td data-label="Source" className="sub">{s.source === "ia" ? <>Recherche web (IA){s.sources?.length ? <> · <a href={s.sources[0]} target="_blank" rel="noopener noreferrer">source</a></> : null}</> : s.by ?? "Agent"} · {new Date(s.createdAt).toLocaleDateString("fr-FR")}</td>
                <td className="row" style={{ gap: 8 }}>
                  {s.kind !== "note" && <button className="btn" disabled={busy === s.id} onClick={() => void act(s, "approve")}>Approuver</button>}
                  {s.kind !== "note" && <button className="btn ghost" disabled={busy === s.id} onClick={() => void act(s, "approve", true)}>Modifier</button>}
                  <button className="btn ghost" disabled={busy === s.id} onClick={() => void act(s, "reject")}>{s.kind === "note" ? "Lu" : "Rejeter"}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Reports() {
  const [list, setList] = useState<Report[] | null>(null);
  const load = useCallback(async () => { try { setList((await api<{ reports: Report[] }>("/api/admin/reports")).reports); } catch { setList([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (!list || list.length === 0) return null;
  const act = async (r: Report, action: "remove" | "dismiss") => {
    if (action === "remove" && !confirm(`Supprimer le ${r.phone} de ${r.name} ?`)) return;
    await api(`/api/admin/reports/${r.contactId}`, { method: "POST", json: { phone: r.phone, action } });
    await load();
  };
  return (
    <section className="card">
      <h2>Numéros signalés ({list.length})</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Contact</th><th>Numéro</th><th>Signalé par</th><th></th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.contactId + r.phone}>
                <td className="who">{r.name}{r.label && r.label !== r.name && <div className="sub">{r.label}</div>}</td>
                <td data-label="Numéro" className="mono"><a href={`https://wa.me/${r.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">{r.phone}</a></td>
                <td data-label="Par" className="sub">{(r.by ?? []).join(", ") || "—"}{r.reports > 1 ? ` · ${r.reports}×` : ""} · {new Date(r.lastAt).toLocaleDateString("fr-FR")}</td>
                <td className="row" style={{ gap: 8 }}>
                  <button className="btn ghost" onClick={() => void act(r, "dismiss")}>Garder</button>
                  <button className="btn" onClick={() => void act(r, "remove")}>Supprimer le numéro</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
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
        <Suggestions />
        <Reports />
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
