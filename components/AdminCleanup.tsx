"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./adminApi";
import { AdminTopbar } from "./AdminHome";

type C = { id: string; name: string; label: string | null; phones: string[]; emails: string[]; role: string | null; category: string | null; status: string | null };
type Data = { names: C[]; noPhone: C[]; shared: Array<{ phone: string; contacts: C[] }>; dupes: Array<{ contacts: C[] }> };
type Tab = "names" | "shared" | "dupes" | "noPhone";
const TABS: { key: Tab; label: string; help: string }[] = [
  { key: "names", label: "Noms douteux", help: "Un seul mot, un rôle ou un club à la place du nom : renommez pour permettre l'identification, ou supprimez." },
  { key: "shared", label: "Numéros partagés", help: "Le même numéro sur plusieurs contacts : fusionnez si c'est la même personne, sinon retirez le numéro de celui qui n'est pas le bon." },
  { key: "dupes", label: "Doublons", help: "Même nom sur plusieurs fiches : fusionnez-les (numéros et e-mails sont regroupés)." },
  { key: "noPhone", label: "Sans numéro", help: "Ni téléphone ni e-mail : inutiles dans le carnet, sauf exception." },
];

function Line({ c, children }: { c: C; children?: React.ReactNode }) {
  return (
    <div className="cl-line">
      <div>
        <b>{c.name}</b>{c.label && c.label !== c.name && <span className="sub"> · {c.label}</span>}
        <div className="sub mono">{[...c.phones, ...c.emails].join(" · ") || "—"}{c.status ? <span className="muted-text"> · {c.status}</span> : null}</div>
      </div>
      <div className="row" style={{ gap: 6 }}>{children}</div>
    </div>
  );
}

/** Admin clean-up worklist. Every action is final except "OK" (keep and hide). */
export default function AdminCleanup() {
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>("names");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => { setD(await api<Data>("/api/admin/cleanup")); setSel(new Set()); }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg(label); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : "Erreur"); } finally { setBusy(false); }
  };
  const rename = (c: C) => { const v = prompt("Nom correct (prénom + nom) :", c.name); if (v && v.trim() !== c.name) void run(`${c.name} renommé et reclassé.`, () => api(`/api/admin/contacts/${c.id}`, { method: "PATCH", json: { name: v.trim() } })); };
  const del = (ids: string[]) => { if (ids.length && confirm(`Supprimer définitivement ${ids.length} contact(s) ?`)) void run(`${ids.length} contact(s) supprimé(s).`, () => api("/api/admin/contacts/bulk", { method: "POST", json: { ids, action: "delete" } })); };
  const keep = (ids: string[]) => void run(`${ids.length} contact(s) gardé(s) tel(s) quel(s).`, () => api("/api/admin/cleanup", { method: "POST", json: { ids } }));
  const merge = (cs: C[]) => {
    const name = prompt(`Fusionner ${cs.length} fiches en une seule. Nom à garder :`, [...cs].sort((a, b) => b.name.split(" ").length - a.name.split(" ").length)[0].name);
    if (name === null) return;
    const keepC = cs.find((c) => c.category === "tm_profile") ?? cs[0];
    void run("Fiches fusionnées.", () => api("/api/admin/contacts/merge", { method: "POST", json: { keepId: keepC.id, mergeIds: cs.filter((c) => c.id !== keepC.id).map((c) => c.id), name: name.trim() !== keepC.name ? name.trim() : "" } }));
  };
  const dropPhone = (c: C, phone: string) => {
    const p = c.phones.find((x) => x.replace(/\D/g, "").endsWith(phone));
    if (p && confirm(`Retirer ${p} de ${c.name} ?`)) void run(`Numéro retiré de ${c.name}.`, () => api(`/api/admin/contacts/${c.id}`, { method: "PATCH", json: { phones: c.phones.filter((x) => x !== p) } }));
  };

  if (!d) return <><AdminTopbar title="Nettoyage" /><main className="wrap"><p className="sub">Chargement…</p></main></>;
  const count: Record<Tab, number> = { names: d.names.length, shared: d.shared.length, dupes: d.dupes.length, noPhone: d.noPhone.length };
  const list = tab === "names" ? d.names : tab === "noPhone" ? d.noPhone : [];

  return (
    <>
      <AdminTopbar title="Nettoyage" />
      <main className="wrap" style={{ maxWidth: 1000 }}>
        <h1 style={{ margin: "0 0 12px", fontSize: 26, letterSpacing: "-0.02em" }}>Nettoyage du carnet</h1>
        <div className="chips">{TABS.map((t) => <button key={t.key} className="chip" aria-pressed={tab === t.key} onClick={() => { setTab(t.key); setSel(new Set()); }}>{t.label}<span className="chip-n">{count[t.key]}</span></button>)}</div>
        <p className="sub">{TABS.find((t) => t.key === tab)!.help}</p>
        {msg && <div className="ok" style={{ marginBottom: 10 }}>{msg}</div>}

        {(tab === "names" || tab === "noPhone") && (
          <section className="card">
            <div className="row bulkbar">
              <label className="sub"><input type="checkbox" checked={list.length > 0 && list.every((c) => sel.has(c.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((c) => c.id)) : new Set())} /> Tout sélectionner ({list.length})</label>
              <span className="spacer" />
              <button className="btn ghost" disabled={busy || !sel.size} onClick={() => keep([...sel])}>Garder ({sel.size})</button>
              <button className="btn ghost danger" disabled={busy || !sel.size} onClick={() => del([...sel])}>Supprimer ({sel.size})</button>
            </div>
            {list.length === 0 ? <p className="sub">Rien à traiter.</p> : list.slice(0, 300).map((c) => (
              <div key={c.id} className="row cl-row">
                <input type="checkbox" checked={sel.has(c.id)} onChange={() => setSel((x) => { const n = new Set(x); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                <Line c={c}>
                  <button className="link-btn" disabled={busy} onClick={() => rename(c)}>Renommer</button>
                  <button className="link-btn" disabled={busy} onClick={() => keep([c.id])}>OK</button>
                  <button className="link-btn danger" disabled={busy} onClick={() => del([c.id])}>Suppr.</button>
                </Line>
              </div>
            ))}
            {list.length > 300 && <p className="sub">… {list.length - 300} de plus après traitement de ceux-ci.</p>}
          </section>
        )}

        {tab === "shared" && (d.shared.length === 0 ? <p className="sub">Rien à traiter.</p> : d.shared.map((g) => (
          <section key={g.phone} className="card">
            <div className="row" style={{ marginBottom: 8 }}>
              <b className="mono">…{g.phone}</b><span className="sub">sur {g.contacts.length} fiches</span><span className="spacer" />
              <button className="btn ghost" disabled={busy} onClick={() => merge(g.contacts)}>Même personne : fusionner</button>
              <button className="btn ghost" disabled={busy} onClick={() => keep(g.contacts.map((c) => c.id))}>OK</button>
            </div>
            {g.contacts.map((c) => <Line key={c.id} c={c}><button className="link-btn" disabled={busy} onClick={() => dropPhone(c, g.phone)}>Pas son numéro</button><button className="link-btn" disabled={busy} onClick={() => rename(c)}>Renommer</button></Line>)}
          </section>
        )))}

        {tab === "dupes" && (d.dupes.length === 0 ? <p className="sub">Rien à traiter.</p> : d.dupes.map((g, i) => (
          <section key={i} className="card">
            <div className="row" style={{ marginBottom: 8 }}>
              <b>{g.contacts[0].name}</b><span className="sub">{g.contacts.length} fiches</span><span className="spacer" />
              <button className="btn ghost" disabled={busy} onClick={() => merge(g.contacts)}>Fusionner</button>
              <button className="btn ghost" disabled={busy} onClick={() => keep(g.contacts.map((c) => c.id))}>Personnes différentes</button>
            </div>
            {g.contacts.map((c) => <Line key={c.id} c={c}><button className="link-btn danger" disabled={busy} onClick={() => del([c.id])}>Suppr.</button></Line>)}
          </section>
        )))}
      </main>
    </>
  );
}
