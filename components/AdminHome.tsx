"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { AgentPlan } from "@/lib/types";
import { Activity } from "./Activity";
import { Usage } from "./Usage";
import { api } from "./adminApi";

type _AgentItem = { id: string; name: string; email: string | null; token: string; lastViewAt: string | null; total: number; players: number; pending: number; plan: AgentPlan };

export function AdminTopbar({ title }: { title?: string }) {
  const path = usePathname();
  const nav = [{ href: "/admin", label: "Utilisateurs" }, { href: "/admin/carnet", label: "Carnet partagé" }, { href: "/admin/nettoyage", label: "Nettoyage" }];
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand"><span className="brand-mark" /> <a href="/admin" style={{ color: "#fff", textDecoration: "none" }}>Mercato.help</a> <small className="hide-sm">{title ?? "back office"}</small></div>
        <nav className="adminnav">{nav.map((n) => <a key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}>{n.label}</a>)}</nav>
        <button className="plan" style={{ background: "transparent", cursor: "pointer" }} onClick={async () => { await fetch("/api/admin/login", { method: "DELETE" }); location.href = "/admin"; }}>Déconnexion</button>
      </div>
    </header>
  );
}

export function planBadge(p: AgentPlan) {
  if (p.plan === "team") return <span className="pill under_contract">🔒 Équipe · tout</span>;
  if (p.plan === "full") return <span className="pill tm_profile">Complet{p.fullUntil && new Date(p.fullUntil).getFullYear() < 2100 ? ` → ${new Date(p.fullUntil).toLocaleDateString("fr-FR")}` : ""}</span>;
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

type Suggestion = { id: string; contactId: string; source: "agent" | "ia"; kind: "name" | "club" | "note" | "agent" | "verify"; value: string; createdAt: string; name: string; label: string | null; club: string | null; by: string | null; sources: string[] | null };
const KIND: Record<Suggestion["kind"], string> = { name: "Nom", club: "Club / fonction", note: "Info", agent: "Représentant", verify: "Identité" };
function showValue(s: { kind: string; value: string }): string {
  if (s.kind === "verify") { try { return JSON.parse(s.value).ok ? "C'est bien lui ✓" : "Pas lui ✗ (chercher un autre homonyme)"; } catch { return s.value; } }
  if (s.kind !== "agent") return s.value;
  try { const r = JSON.parse(s.value); return [r.agent, r.agency, r.officePhone, r.businessEmail, r.asOf ? `(${r.asOf})` : null].filter(Boolean).join(" · "); } catch { return s.value; }
}

function Suggestions() {
  const [list, setList] = useState<Suggestion[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<"all" | Suggestion["kind"]>("all");
  const [src, setSrc] = useState<"all" | Suggestion["source"]>("all");
  const load = useCallback(async () => { try { setList((await api<{ suggestions: Suggestion[] }>("/api/admin/suggestions")).suggestions); } catch { setList([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (!list || list.length === 0) return null;
  const shown = list.filter((s) => (kind === "all" || s.kind === kind) && (src === "all" || s.source === src));
  const allOn = shown.length > 0 && shown.every((s) => sel.has(s.id));
  const toggle = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const act = async (s: Suggestion, action: "approve" | "reject", edit = false) => {
    let value: string | undefined;
    if (edit) { const v = prompt(`${KIND[s.kind]} pour ${s.name} :`, s.value); if (v === null) return; value = v; }
    setBusy(s.id);
    try { await api(`/api/admin/suggestions/${s.id}`, { method: "POST", json: { action, value } }); } finally { setBusy(null); }
    setSel((x) => { const n = new Set(x); n.delete(s.id); return n; });
    await load();
  };
  const bulk = async (action: "approve" | "reject") => {
    const ids = shown.filter((s) => sel.has(s.id) && (action === "reject" || s.kind !== "note")).map((s) => s.id);
    if (!ids.length) return;
    if (!confirm(`${action === "approve" ? "Approuver" : "Rejeter"} ${ids.length} proposition(s) ?`)) return;
    const step = action === "approve" ? 10 : 200;
    let done = 0;
    try {
      for (let i = 0; i < ids.length; i += step) {
        setBusy(`${action === "approve" ? "Application" : "Rejet"} : ${Math.min(i + step, ids.length)} / ${ids.length}`);
        const r = await api<{ done: number }>("/api/admin/suggestions/bulk", { method: "POST", json: { ids: ids.slice(i, i + step), action } });
        done += r.done;
      }
    } finally { setBusy(null); }
    setSel(new Set());
    await load();
    alert(`${done} proposition(s) ${action === "approve" ? "appliquée(s)" : "rejetée(s)"}.`);
  };
  const nSel = shown.filter((s) => sel.has(s.id)).length;
  return (
    <section className="card">
      <h2>Propositions de correction ({list.length})</h2>
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="chips" style={{ margin: 0 }}>
          {(["all", "verify", "name", "club", "agent", "note"] as const).map((k) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "all" ? "Tout" : KIND[k]}<span className="chip-n">{list.filter((s) => (k === "all" || s.kind === k) && (src === "all" || s.source === src)).length}</span></button>)}
          {(["all", "ia", "agent"] as const).map((k) => <button key={k} className="chip" aria-pressed={src === k} onClick={() => setSrc(k)}>{k === "all" ? "Toutes sources" : k === "ia" ? "IA" : "Agents"}</button>)}
        </div>
      </div>
      <div className="row bulkbar">
        <label className="sub"><input type="checkbox" checked={allOn} onChange={() => setSel((x) => { const n = new Set(x); shown.forEach((s) => (allOn ? n.delete(s.id) : n.add(s.id))); return n; })} /> Tout sélectionner ({shown.length})</label>
        <span className="spacer" />
        {busy && <span className="sub">{busy}</span>}
        <button className="btn" disabled={!nSel || Boolean(busy)} onClick={() => void bulk("approve")}>Approuver ({nSel})</button>
        <button className="btn ghost" disabled={!nSel || Boolean(busy)} onClick={() => void bulk("reject")}>Rejeter ({nSel})</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th></th><th>Contact</th><th>Proposition</th><th>Source</th><th></th></tr></thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id} className={sel.has(s.id) ? "is-sel" : undefined}>
                <td><input type="checkbox" aria-label={`Sélectionner ${s.name}`} checked={sel.has(s.id)} onChange={() => toggle(s.id)} /></td>
                <td className="who">{s.name}{s.label && s.label !== s.name && <div className="sub">{s.label}</div>}</td>
                <td data-label="Proposition"><span className="sub">{KIND[s.kind]} :</span> <b>{showValue(s)}</b></td>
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

type Fb = { id: string; type: "suggestion" | "report"; source: "agent" | "ia"; kind: string; value: string; status: string; auto: boolean; at: string; resolvedAt: string | null; contactId: string; name: string; by: string | null };
const FB_STATUS: Record<string, string> = { open: "⏳ À traiter", approved: "✓ Appliqué", rejected: "✗ Rejeté", removed: "✓ Numéro retiré", dismissed: "✗ Ignoré" };

/** Always visible: what users and the AI sent back, and what became of it. */
function FeedbackHistory() {
  const [items, setItems] = useState<Fb[] | null>(null);
  const [days, setDays] = useState(30);
  const [src, setSrc] = useState<"all" | "agent" | "ia">("agent");
  const [n, setN] = useState(50);
  const load = useCallback(async () => { try { setItems((await api<{ items: Fb[] }>(`/api/admin/feedback?days=${days}`)).items); } catch { setItems([]); } }, [days]);
  useEffect(() => { void load(); }, [load]);
  const shown = (items ?? []).filter((x) => src === "all" || x.source === src);
  const open = (items ?? []).filter((x) => x.status === "open").length;
  const label = (x: Fb) => x.type === "report" ? "Numéro erroné" : (KIND as Record<string, string>)[x.kind] ?? x.kind;
  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Retours des utilisateurs et de l&apos;IA</h2>
        <span className="sub">{open ? `${open} à traiter (ci-dessus)` : "Rien à traiter"}</span>
        <span className="spacer" />
        <div className="chips" style={{ margin: 0 }}>
          {(["agent", "ia", "all"] as const).map((k) => <button key={k} className="chip" aria-pressed={src === k} onClick={() => { setSrc(k); setN(50); }}>{k === "agent" ? "Utilisateurs" : k === "ia" ? "IA" : "Tout"}<span className="chip-n">{(items ?? []).filter((x) => k === "all" || x.source === k).length}</span></button>)}
        </div>
        <select className="field" style={{ maxWidth: 130 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période">
          <option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option><option value={365}>1 an</option>
        </select>
      </div>
      {!items ? <p className="sub">Chargement…</p> : shown.length === 0 ? <p className="sub">Aucun retour {src === "agent" ? "des utilisateurs" : src === "ia" ? "de l'IA" : ""} sur la période.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Quand</th><th>Contact</th><th>Retour</th><th>De</th><th>Résultat</th></tr></thead>
            <tbody>
              {shown.slice(0, n).map((x) => (
                <tr key={x.type + x.id}>
                  <td className="mono sub" style={{ whiteSpace: "nowrap" }}>{new Date(x.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  <td className="who">{x.name}</td>
                  <td><span className="sub">{label(x)} :</span> {x.type === "report" ? <span className="mono">{x.value}</span> : showValue(x)}</td>
                  <td className="sub">{x.source === "ia" ? "IA (recherche web)" : x.by ?? "Utilisateur supprimé"}</td>
                  <td className="sub" style={{ whiteSpace: "nowrap" }}>{FB_STATUS[x.status] ?? x.status}{x.auto && x.status === "approved" ? " · auto" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > n && <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => setN(n + 100)}>Voir plus ({shown.length - n})</button>}
        </div>
      )}
    </section>
  );
}

type AccessReq = { id: string; name: string; org: string | null; phone: string | null; email: string | null; referrer: string | null; message: string | null; status: "open" | "accepted" | "refused"; createdAt: string; agentId: string | null; agentName: string | null };

/** Requests sent from the landing page: accept = create the user and hand over the link. */
function AccessRequests({ onCreated }: { onCreated: () => void }) {
  const [list, setList] = useState<AccessReq[] | null>(null);
  const [level, setLevel] = useState<Record<string, "trial" | "full" | "full_noagent" | "team">>({});
  const [done, setDone] = useState<Record<string, { link: string; phone: string | null; email: string | null; name: string; existing: boolean }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [showOld, setShowOld] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => { try { setList((await api<{ requests: AccessReq[] }>("/api/admin/access-requests")).requests); } catch { setList([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  const accept = async (r: AccessReq) => {
    if (busy) return;
    setErr(null); setBusy(r.id);
    try {
      const a = await api<{ id: string; token: string; existing: boolean }>(`/api/admin/access-requests/${r.id}/accept`, { method: "POST", json: { access: level[r.id] ?? "trial" } });
      setDone((d) => ({ ...d, [r.id]: { link: `${location.origin}/a/${a.token}`, phone: r.phone, email: r.email ?? null, name: r.name, existing: a.existing } }));
      onCreated(); await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(null); }
  };
  const refuse = async (r: AccessReq) => { if (!confirm(`Refuser la demande de ${r.name} ?`)) return; await api(`/api/admin/access-requests/${r.id}`, { method: "PATCH", json: { status: "refused" } }); await load(); };
  const open = (list ?? []).filter((r) => r.status === "open");
  const old = (list ?? []).filter((r) => r.status !== "open");
  const waText = (x: { link: string; name: string }) => `Bonjour ${x.name.split(" ")[0]}, votre accès Mercato.help est prêt : ${x.link}\nOuvrez-le sur votre téléphone et acceptez les conditions.`;
  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>Demandes d&apos;accès</h2>
        <span className="sub">{open.length ? `${open.length} en attente` : "Aucune demande en attente"}</span>
        <span className="spacer" />
        {old.length > 0 && <button className="link-btn" onClick={() => setShowOld(!showOld)}>{showOld ? "Masquer" : "Voir"} les traitées ({old.length})</button>}
      </div>
      {err && <p className="err">{err}</p>}
      {Object.entries(done).map(([rid, x]) => (
        <div key={rid} className="okbox">
          ✓ {x.existing ? <>Utilisateur existant rattaché : <b>{x.name}</b> (niveau d&apos;accès inchangé).</> : <>Accès créé pour <b>{x.name}</b>.</>}{" "}
          <button className="link-btn" onClick={() => void navigator.clipboard.writeText(x.link)}>Copier le lien</button>
          {x.email && <>{" · "}<a href={`mailto:${x.email}?subject=${encodeURIComponent("Votre accès Mercato.help")}&body=${encodeURIComponent(waText(x))}`}>Envoyer par e-mail</a> <span className="sub">({x.email})</span></>}
          {(x.phone || !x.email) && <>{" · "}<a href={`https://wa.me/${(x.phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(waText(x))}`} target="_blank" rel="noopener noreferrer">Envoyer par WhatsApp{x.phone ? "" : " (choisir le contact)"}</a></>}
        </div>
      ))}
      {open.length > 0 && (
        <ul className="req-list">
          {open.map((r) => (
            <li key={r.id} className="req">
              <div className="req-main">
                <b>{r.name}</b>{r.org && <span> · {r.org}</span>}
                <div className="sub">{[r.phone, r.email, r.referrer && `recommandé par ${r.referrer}`, new Date(r.createdAt).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ")}</div>
                {r.message && <div className="req-msg">« {r.message} »</div>}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <select className="field" style={{ width: "auto" }} value={level[r.id] ?? "trial"} onChange={(e) => setLevel({ ...level, [r.id]: e.target.value as "trial" })} aria-label="Niveau d'accès">
                  <option value="trial">Essai</option><option value="full">Complet</option><option value="full_noagent">Complet sans agents</option><option value="team">Équipe</option>
                </select>
                <button className="btn" disabled={busy !== null} onClick={() => void accept(r)}>{busy === r.id ? "…" : "Accepter"}</button>
                <button className="btn ghost" onClick={() => void refuse(r)}>Refuser</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {showOld && (
        <ul className="req-list">
          {old.map((r) => (
            <li key={r.id} className="req">
              <div className="req-main"><b>{r.name}</b>{r.org && <span> · {r.org}</span>}<div className="sub">{[r.phone, r.email].filter(Boolean).join(" · ")}</div></div>
              <span className="sub">{r.status === "accepted" ? <>✓ Acceptée{r.agentId && <> → <a href={`/admin/agents/${r.agentId}`}>{r.agentName ?? "utilisateur"}</a></>}</> : "✗ Refusée"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type JobStatus = { job: string; label: string; every: string; lastStart: string | null; lastOk: string | null; lastError: string | null; lastErrorAt: string | null; runs24h: number; failed24h: number; late: boolean; running: boolean };
type HealthData = { jobs: JobStatus[]; sources: { apiFootball: { usedToday: number | null; dailyBudget: number; hour: { target: number; usedHour: number } | null; plan: { perDay: number | null; perMinute: number | null } } | null; ai: boolean; aiCredit: { since: string; message: string } | null }; statuses: { visible: number; stale: number; errors: number; players: number; playersAf: number; playersUnchecked: number }; mail: boolean };

function ago(iso: string | null): string {
  if (!iso) return "jamais";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
}

/** Background jobs and data sources: green line when all is well, details when something is wrong. */
function Health() {
  const [h, setH] = useState<HealthData | null>(null);
  const [open, setOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const load = () => api<HealthData>("/api/admin/health").then(setH).catch(() => setH(null));
  useEffect(() => { void load(); }, []);
  const clear = async () => {
    setClearing(true);
    try { await api("/api/admin/health", { method: "DELETE" }); await load(); } finally { setClearing(false); }
  };
  if (!h) return null;
  const af = h.sources.apiFootball;
  const afHigh = af && af.usedToday !== null && af.usedToday >= af.dailyBudget * 0.9;
  const staleHigh = h.statuses.visible > 0 && h.statuses.stale / h.statuses.visible > 0.2;
  const problems = [
    ...h.jobs.filter((j) => j.late).map((j) => `${j.label} : dernier succès ${ago(j.lastOk)} (attendu ${j.every})`),
    ...h.jobs.filter((j) => !j.late && j.failed24h > 0).map((j) => `${j.label} : ${j.failed24h} exécution(s) en erreur sur 24 h`),
    ...(h.sources.aiCredit ? [`Crédit IA épuisé : vérifications web en pause (rechargez le compte Unlid).`] : []),
    ...(afHigh ? [`API-Football : ${af!.usedToday}/${af!.dailyBudget} appels utilisés aujourd'hui`] : []),
    ...(staleHigh ? [`${h.statuses.stale} statuts visibles par les utilisateurs datent de plus de 3 jours`] : []),
  ];
  return (
    <section className="card" style={problems.length ? { borderLeft: "4px solid var(--red)" } : undefined}>
      <div className="row">
        <h2 style={{ margin: 0 }}>{problems.length ? `⚠ ${problems.length} point(s) à surveiller` : "✓ Tâches automatiques OK"}</h2>
        <span className="spacer" />
        {h.jobs.some((j) => j.failed24h > 0 || j.lastError) && <button className="link-btn" disabled={clearing} onClick={() => void clear()} title="Oublier les erreurs passées (problème réglé)">{clearing ? "…" : "Effacer les erreurs"}</button>}
        <button className="link-btn" onClick={() => setOpen(!open)}>{open ? "Masquer" : "Détails"}</button>
      </div>
      {problems.length > 0 && <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>{problems.map((p) => <li key={p} className="err" style={{ marginTop: 2 }}>{p}</li>)}</ul>}
      {open && (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Tâche</th><th>Fréquence</th><th>Dernier succès</th><th>24 h</th><th>Dernière erreur</th></tr></thead>
            <tbody>
              {h.jobs.map((j) => (
                <tr key={j.job}>
                  <td>{j.late ? "⚠ " : "✓ "}{j.label}{j.running ? " (en cours)" : ""}</td>
                  <td className="sub">{j.every}</td>
                  <td>{ago(j.lastOk)}</td>
                  <td className="sub">{j.runs24h} exéc. · {j.failed24h} en erreur</td>
                  <td className="sub" style={{ maxWidth: 360, whiteSpace: "pre-wrap" }}>{j.lastError ? `${ago(j.lastErrorAt)} : ${j.lastError.slice(0, 300)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub" style={{ marginTop: 8 }}>
            API-Football : {af ? `${af.usedToday ?? "?"}/${af.dailyBudget} appels aujourd'hui${af.hour ? ` (cette heure ${af.hour.usedHour}/${af.hour.target})` : ""}${af.plan.perDay ? ` · forfait ${af.plan.perDay}/jour` : ""}` : "non configuré"} ·
            Joueurs : {h.statuses.players} dont {h.statuses.playersAf} avec statut API-Football, {h.statuses.playersUnchecked} jamais vérifiés · IA : {!h.sources.ai ? "désactivée" : h.sources.aiCredit ? "crédit épuisé" : "active"} ·
            Statuts visibles : {h.statuses.visible} dont {h.statuses.stale} de plus de 3 jours, {h.statuses.errors} en erreur · Alertes e-mail : {h.mail ? "actives" : "désactivées (RESEND_API_KEY manquant)"}
          </p>
        </div>
      )}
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

type Catalog = { total: number; team: number };
type UserItem = { id: string; name: string; email: string | null; token: string; lastViewAt: string | null; team: boolean; quotaExtra: number; fullUntil: string | null; hideAgents: boolean; showNews: boolean; unlocked: number; views7: number; contacts7: number; plan: AgentPlan };
type Level = "trial" | "pack" | "full" | "full_noagent" | "team";

export function levelOf(u: { team: boolean; fullUntil: string | null; quotaExtra: number; hideAgents?: boolean }): Level {
  if (u.team) return "team";
  if (u.fullUntil && new Date(u.fullUntil).getTime() > Date.now()) return u.hideAgents ? "full_noagent" : "full";
  return u.quotaExtra > 0 ? "pack" : "trial";
}

/** PATCH body that puts a user on a given access level. */
export function levelPatch(level: Level, opts: { packSize?: number; fullUntil?: string | null } = {}) {
  switch (level) {
    case "team": return { team: true, fullUntil: null, hideAgents: false };
    case "full": return { team: false, fullUntil: opts.fullUntil ?? "2200-01-01T00:00:00Z", hideAgents: false };
    case "full_noagent": return { team: false, fullUntil: opts.fullUntil ?? "2200-01-01T00:00:00Z", hideAgents: true };
    case "pack": return { team: false, fullUntil: null, quotaExtra: Math.max(1, opts.packSize ?? 50), hideAgents: false };
    default: return { team: false, fullUntil: null, quotaExtra: 0, hideAgents: false };
  }
}

export const LEVELS: { key: Level; label: string; help: string }[] = [
  { key: "trial", label: "Essai", help: "5 contacts" },
  { key: "pack", label: "Pack", help: "5 + N contacts" },
  { key: "full", label: "Complet", help: "Tout le carnet, agents compris, hors contacts équipe" },
  { key: "full_noagent", label: "Complet sans agents", help: "Tout le carnet sauf les agents, hors contacts équipe" },
  { key: "team", label: "🔒 Équipe", help: "Tout, y compris les contacts équipe" },
];

export default function AdminHome() {
  const [users, setUsers] = useState<UserItem[] | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<"trial" | "full" | "full_noagent" | "team">("team");
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/agents", { cache: "no-store" });
    if (res.status === 401) return setNeedLogin(true);
    const d = await res.json();
    if (!res.ok) return setErr(d.error ?? "Erreur");
    setNeedLogin(false);
    setUsers(d.agents);
    setCatalog(d.catalog);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (needLogin) return <Login onDone={() => void load()} />;

  const linkOf = (u: UserItem) => `${location.origin}/a/${u.token}`;
  const setLevel = async (u: UserItem, level: Level) => {
    let packSize: number | undefined;
    if (level === "pack") { const v = prompt(`Nombre de contacts en plus de l'essai pour ${u.name} :`, String(u.quotaExtra || 50)); if (v === null) return; packSize = Number(v) || 50; }
    try { await api(`/api/admin/agents/${u.id}`, { method: "PATCH", json: levelPatch(level, { packSize }) }); setInfo(`${u.name} : accès « ${LEVELS.find((l) => l.key === level)!.label} ».`); await load(); }
    catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); }
  };
  const shown = (users ?? []).filter((u) => !q.trim() || `${u.name} ${u.email ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const counts = Object.fromEntries(LEVELS.map((l) => [l.key, (users ?? []).filter((u) => levelOf(u) === l.key).length]));

  return (
    <>
      <AdminTopbar />
      <main className="wrap">
        {catalog && (
          <div className="stats3">
            <div><b>{catalog.total.toLocaleString("fr-FR")}</b><span>contacts dans le carnet partagé</span></div>
            <div><b>{catalog.team.toLocaleString("fr-FR")}</b><span>dont réservés à l'équipe</span></div>
            <div><b>{users?.length ?? 0}</b><span>utilisateurs · {counts.team} équipe · {counts.full} complet · {(counts.trial ?? 0) + (counts.pack ?? 0)} essai/pack</span></div>
            <div><a className="btn ghost" style={{ textDecoration: "none", display: "inline-block" }} href="/admin/carnet">Gérer le carnet →</a></div>
          </div>
        )}
        <Health />
        <AccessRequests onCreated={() => void load()} />
        <Suggestions />
        <Reports />
        <FeedbackHistory />

        <section className="card">
          <h2>Nouvel utilisateur</h2>
          <form className="row" onSubmit={async (e) => {
            e.preventDefault(); setErr(null);
            try {
              const { id } = await api<{ id: string }>("/api/admin/agents", { method: "POST", json: { name, email, access } });
              setName(""); setEmail("");
              await load();
              setInfo("Utilisateur créé : copiez son lien dans la liste ci-dessous.");
              void id;
            } catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); }
          }}>
            <input className="field" style={{ flex: 2 }} placeholder="Nom (agent, agence…)" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="field" style={{ flex: 2 }} placeholder="E-mail (optionnel)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <select className="field" style={{ flex: 1 }} value={access} onChange={(e) => setAccess(e.target.value as typeof access)} aria-label="Accès">
              <option value="team">🔒 Équipe (tout)</option>
              <option value="full">Complet (hors équipe)</option>
              <option value="full_noagent">Complet sans agents</option>
              <option value="trial">Essai (5 contacts)</option>
            </select>
            <button className="btn" disabled={!name.trim()}>Créer</button>
          </form>
          {err && <div className="err">{err}</div>}
          {info && <div className="ok">{info}</div>}
        </section>

        <section className="card">
          <div className="row" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>Utilisateurs ({users?.length ?? 0})</h2>
            <span className="spacer" />
            <input className="field" style={{ maxWidth: 240 }} type="search" placeholder="Chercher…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!users ? <p className="sub">Chargement…</p> : users.length === 0 ? <p className="sub">Aucun utilisateur pour l'instant.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Utilisateur</th><th>Accès</th><th>Voit</th><th title="Actualité des joueurs">📰 Actu</th><th>7 jours</th><th className="hide-sm">Dernière visite</th><th>Lien</th></tr></thead>
                <tbody>
                  {shown.map((u) => (
                    <tr key={u.id}>
                      <td className="who"><a href={`/admin/agents/${u.id}`}>{u.name}</a>{u.email && <div className="sub">{u.email}</div>}</td>
                      <td data-label="Accès">
                        <select className="field" style={{ minWidth: 150 }} value={levelOf(u)} onChange={(e) => void setLevel(u, e.target.value as Level)} aria-label={`Accès de ${u.name}`}>
                          {LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}{l.key === "pack" && levelOf(u) === "pack" ? ` (+${u.quotaExtra})` : ""}</option>)}
                        </select>
                      </td>
                      <td data-label="Voit" className="mono">{u.plan.visible.toLocaleString("fr-FR")} / {u.plan.total.toLocaleString("fr-FR")}</td>
                      <td data-label="📰 Actu"><label className="row" style={{ gap: 6 }} title="Afficher l'actualité des joueurs à cet utilisateur"><input type="checkbox" checked={u.showNews} onChange={async (e) => { const on = e.target.checked; await api(`/api/admin/agents/${u.id}`, { method: "PATCH", json: { showNews: on } }); setInfo(`Actualité ${on ? "activée" : "désactivée"} pour ${u.name}.`); await load(); }} /><span className="sub">{u.showNews ? "Oui" : "Non"}</span></label></td>
                      <td data-label="7 jours" className="sub mono" title="Visites · contacts appelés / écrits">{u.views7} 👁 · {u.contacts7} 📞</td>
                      <td className="hide-sm sub mono">{u.lastViewAt ? new Date(u.lastViewAt).toLocaleString("fr-FR") : "jamais"}</td>
                      <td data-label="Lien" className="row" style={{ gap: 6 }}>
                        <button className="btn ghost" onClick={() => { void navigator.clipboard.writeText(linkOf(u)); setInfo(`Lien de ${u.name} copié.`); }}>Copier</button>
                        <a className="btn ghost" style={{ textDecoration: "none" }} href={`https://wa.me/?text=${encodeURIComponent(`Votre accès Mercato.help : ${linkOf(u)}`)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                        <a className="btn ghost" style={{ textDecoration: "none" }} href={`/admin/agents/${u.id}`}>Gérer</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <Usage />
        <Activity title="Activité récente" limit={100} />
      </main>
    </>
  );
}
