"use client";

import { useCallback, useEffect, useState } from "react";
import type { AgentPlan } from "@/lib/types";
import { Activity } from "./Activity";

type Device = { id: string; label: string | null; ip: string | null; status: "ok" | "pending" | "blocked"; firstSeen: string; lastSeen: string };

function Devices({ id }: { id: string }) {
  const [d, setD] = useState<{ devices: Device[]; max: number } | null>(null);
  const load = useCallback(async () => setD(await api(`/api/admin/agents/${id}/devices`)), [id]);
  useEffect(() => { void load(); }, [load]);
  const act = async (deviceId: string, body: Record<string, unknown>) => { await api(`/api/admin/agents/${id}/devices`, { method: "PATCH", json: { deviceId, ...body } }); await load(); };
  if (!d) return null;
  const okN = d.devices.filter((x) => x.status === "ok").length;
  return (
    <section className="card">
      <h2>Appareils <span className="sub" style={{ fontWeight: 400 }}>({okN} / {d.max} autorisés · au-delà, chaque nouvel appareil attend votre validation)</span></h2>
      {d.devices.length === 0 ? <p className="sub">Lien pas encore ouvert.</p> : (
        <ul className="cands">
          {d.devices.map((x) => (
            <li key={x.id}>
              <b>{x.label ?? "Appareil"}</b> <span className="sub mono">{x.ip ?? ""} · 1re fois {new Date(x.firstSeen).toLocaleDateString("fr-FR")} · dernière {new Date(x.lastSeen).toLocaleString("fr-FR")}</span>{" "}
              {x.status === "ok" ? <span className="vbadge ok">autorisé</span> : x.status === "pending" ? <span className="vbadge q">en attente</span> : <span className="vbadge q">bloqué</span>}{" "}
              {x.status !== "ok" && <button className="link-btn" onClick={() => void act(x.id, { status: "ok" })}>Autoriser</button>}{" "}
              {x.status !== "blocked" && <button className="link-btn danger" onClick={() => void act(x.id, { status: "blocked" })}>Bloquer</button>}{" "}
              <button className="link-btn" onClick={() => void act(x.id, { remove: true })}>Oublier</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
import { api } from "./adminApi";
import { AdminTopbar, LEVELS, levelOf, levelPatch, planBadge } from "./AdminHome";

type Code = { id: string; code_hint: string; kind: "quota" | "full"; quota: number | null; days: number | null; label: string | null; revoked: boolean; redeemed_at: string | null; created_at: string };
type Detail = {
  agent: { id: string; name: string; email: string | null; token: string; quotaExtra: number; fullUntil: string | null; team: boolean; trusted: boolean; hideAgents: boolean; showNews: boolean; termsAcceptedAt: string | null; lastViewAt: string | null; unlocked: number };
  catalog: { total: number; team: number; agents?: number };
  plan: AgentPlan;
  codes: Code[];
};
type Level = (typeof LEVELS)[number]["key"];

/** One user: access level, private link, codes. The contact book itself is managed in /admin/carnet. */
export default function AdminAgent({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [level, setLevel] = useState<Level>("trial");
  const [packSize, setPackSize] = useState(50);
  const [until, setUntil] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [codeKind, setCodeKind] = useState<"quota" | "full">("full");
  const [codeQty, setCodeQty] = useState(50);
  const [codeDays, setCodeDays] = useState(0);
  const [newCode, setNewCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const x = await api<Detail>(`/api/admin/agents/${id}`);
      setD(x);
      setLevel(levelOf(x.agent));
      setPackSize(x.agent.quotaExtra || 50);
      setUntil(x.agent.fullUntil && new Date(x.agent.fullUntil).getFullYear() < 2100 ? x.agent.fullUntil.slice(0, 10) : "");
      setName(x.agent.name);
      setEmail(x.agent.email ?? "");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const patch = async (body: Record<string, unknown>, msg: string) => {
    setErr(null); setInfo(null);
    try { await api(`/api/admin/agents/${id}`, { method: "PATCH", json: body }); setInfo(msg); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
  };

  if (!d) return <><AdminTopbar /><main className="wrap">{err ? <div className="err">{err}</div> : <p className="sub">Chargement…</p>}</main></>;
  const link = `${location.origin}/a/${d.agent.token}`;
  const sees = level === "full_noagent" ? d.catalog.total - d.catalog.team - (d.catalog.agents ?? 0) : level === "team" ? d.catalog.total : level === "trial" ? 5 : level === "pack" ? 5 + packSize : d.catalog.total - d.catalog.team;

  return (
    <>
      <AdminTopbar title={d.agent.name} />
      <main className="wrap" style={{ maxWidth: 900 }}>
        <div className="row" style={{ marginBottom: 16 }}>
          <a href="/admin" className="sub">← Utilisateurs</a>
          <h1 style={{ margin: 0, fontSize: 26, letterSpacing: "-0.02em" }}>{d.agent.name}</h1>
          {planBadge(d.plan)}
          <span className="spacer" />
          <a className="btn ghost" style={{ textDecoration: "none" }} href={link} target="_blank" rel="noopener noreferrer">Voir comme l'utilisateur ↗</a>
        </div>
        {info && <div className="ok" style={{ marginBottom: 12 }}>{info}</div>}
        {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}

        <section className="card">
          <h2>Accès au carnet partagé</h2>
          <div className="levels" role="radiogroup">
            {LEVELS.map((l) => (
              <label key={l.key}>
                <input type="radio" name="level" value={l.key} checked={level === l.key} onChange={() => setLevel(l.key)} hidden />
                <b>{l.label}</b><span className="sub">{l.help}</span>
              </label>
            ))}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            {level === "pack" && <><input className="field" style={{ maxWidth: 110 }} type="number" min={1} value={packSize} onChange={(e) => setPackSize(Number(e.target.value))} aria-label="Contacts en plus" /><span className="sub">contacts en plus de l'essai</span></>}
            {(level === "full" || level === "full_noagent") && <><span className="sub">Jusqu'au</span><input className="field" style={{ maxWidth: 170 }} type="date" value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Date de fin" /><span className="sub">(vide = sans fin)</span></>}
            <span className="spacer" />
            <span className="sub">Verra {Math.min(sees, d.catalog.total).toLocaleString("fr-FR")} contact(s)</span>
            <button className="btn" onClick={() => void patch(levelPatch(level, { packSize, fullUntil: until ? new Date(until + "T23:59:59Z").toISOString() : null }), "Accès mis à jour.")}>Enregistrer</button>
          </div>
          <p className="sub" style={{ marginBottom: 0 }}>
            Essai et pack : les contacts ouverts restent ouverts (joueurs identifiés en premier). Les contacts 🔒 équipe ne sont visibles qu'avec l'accès Équipe.
            {d.agent.unlocked ? ` ${d.agent.unlocked} contact(s) déjà ouverts pour cet utilisateur.` : ""}
          </p>
        </section>

        <Devices id={id} />

        <Activity agentId={id} title="Activité de l'utilisateur" limit={150} />

        <section className="card">
          <h2>Lien privé</h2>
          <div className="row">
            <div className="secret">{link}</div>
            <button className="btn ghost" onClick={() => { void navigator.clipboard.writeText(link); setInfo("Lien copié."); }}>Copier</button>
            <a className="btn ghost" style={{ textDecoration: "none" }} href={`https://wa.me/?text=${encodeURIComponent(`Votre accès Mercato.help : ${link}`)}`} target="_blank" rel="noopener noreferrer">Envoyer par WhatsApp</a>
          </div>
          <p className="sub" style={{ marginBottom: 0 }}>
            {d.agent.lastViewAt ? `Dernière visite : ${new Date(d.agent.lastViewAt).toLocaleString("fr-FR")}.` : "Pas encore consulté."}{" "}
            <button className="link-btn danger" onClick={() => { if (confirm("Générer un nouveau lien ? L'ancien cessera de fonctionner.")) void patch({ rotateToken: true }, "Nouveau lien généré."); }}>Régénérer le lien</button>
          </p>
          <p className="sub" style={{ marginBottom: 0 }}>
            {d.agent.termsAcceptedAt ? `✓ Conditions d'accès acceptées le ${new Date(d.agent.termsAcceptedAt).toLocaleString("fr-FR")}.` : "⚠ Conditions d'accès pas encore acceptées : le carnet reste fermé pour cet utilisateur."}{" "}
            {d.agent.termsAcceptedAt && <button className="link-btn" onClick={() => void patch({ resetTerms: true }, "L'utilisateur devra de nouveau accepter les conditions.")}>Redemander l&apos;acceptation</button>}
          </p>
        </section>

        <section className="card">
          <h2>Options de cet utilisateur</h2>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={d.agent.trusted} onChange={(e) => void patch({ trusted: e.target.checked }, e.target.checked ? "Ses corrections s'appliqueront automatiquement." : "Ses corrections passeront par la validation.")} />
            <span><b>Appliquer automatiquement</b> ses corrections (nom, club, représentant) et ses signalements de numéro erroné, sans validation admin.</span>
          </label>
          <label className="row" style={{ gap: 8, marginTop: 8 }}>
            <input type="checkbox" checked={d.agent.showNews} onChange={(e) => void patch({ showNews: e.target.checked }, e.target.checked ? "L'actualité des joueurs est affichée pour cet utilisateur." : "L'actualité est masquée pour cet utilisateur.")} />
            <span><b>📰 Actualité des joueurs et entraîneurs</b> : titres de presse des 7 derniers jours et filtre « Dans l&apos;actu ».</span>
          </label>
        </section>

        <section className="card">
          <h2>Profil</h2>
          <div className="row">
            <input className="field" style={{ flex: 2 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom" />
            <input className="field" style={{ flex: 2 }} type="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail" />
            <button className="btn ghost" disabled={!name.trim()} onClick={() => void patch({ name, email: email || null }, "Profil enregistré.")}>Enregistrer</button>
          </div>
        </section>

        <section className="card">
          <h2>Codes d'accès <span className="sub" style={{ fontWeight: 400 }}>(optionnel : l'utilisateur active lui-même son accès)</span></h2>
          <div className="row">
            <select className="field" value={codeKind} onChange={(e) => setCodeKind(e.target.value as "quota" | "full")}>
              <option value="full">Accès complet</option>
              <option value="quota">Pack (contacts en plus)</option>
            </select>
            {codeKind === "quota"
              ? <input className="field" style={{ maxWidth: 110 }} type="number" min={1} value={codeQty} onChange={(e) => setCodeQty(Number(e.target.value))} aria-label="Nombre de contacts" />
              : <input className="field" style={{ maxWidth: 110 }} type="number" min={0} value={codeDays} onChange={(e) => setCodeDays(Number(e.target.value))} aria-label="Durée en jours (0 = illimitée)" />}
            <span className="sub">{codeKind === "quota" ? "contacts" : "jours (0 = sans fin)"}</span>
            <button className="btn" onClick={async () => {
              setNewCode(null);
              try {
                const r = await api<{ code: { code: string } }>(`/api/admin/agents/${id}/codes`, { method: "POST", json: codeKind === "quota" ? { kind: "quota", quota: codeQty } : { kind: "full", days: codeDays > 0 ? codeDays : null } });
                setNewCode(r.code.code);
                void load();
              } catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
            }}>Générer</button>
          </div>
          {newCode && <div className="row" style={{ marginTop: 10 }}><span className="newcode">{newCode}</span><button className="btn ghost" onClick={() => void navigator.clipboard.writeText(newCode)}>Copier</button><span className="sub">Affiché une seule fois.</span></div>}
          {d.codes.length > 0 && (
            <ul className="cands" style={{ marginTop: 10 }}>
              {d.codes.map((c) => (
                <li key={c.id} className="mono">
                  …{c.code_hint} · {c.kind === "quota" ? `pack ${c.quota}` : `complet ${c.days ? c.days + " j" : "sans fin"}`} ·{" "}
                  {c.revoked ? "révoqué" : c.redeemed_at ? `utilisé le ${new Date(c.redeemed_at).toLocaleDateString("fr-FR")}` : <>en attente <button className="link-btn danger" onClick={async () => { await api(`/api/admin/agents/${id}/codes?codeId=${c.id}`, { method: "DELETE" }); void load(); }}>révoquer</button></>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h2>Zone sensible</h2>
          <div className="row">
            <button className="btn ghost" onClick={() => void patch({ ...levelPatch("trial"), rotateToken: true }, "Accès retiré et lien désactivé.")}>Retirer l'accès (essai + nouveau lien)</button>
            <button className="btn ghost danger" onClick={async () => {
              if (!confirm(`Supprimer ${d.agent.name} ? Son lien cessera de fonctionner. Le carnet partagé n'est pas touché.`)) return;
              await api(`/api/admin/agents/${id}`, { method: "DELETE" });
              location.href = "/admin";
            }}>Supprimer l'utilisateur</button>
          </div>
        </section>
      </main>
    </>
  );
}
