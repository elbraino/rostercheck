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

type Fb = {
  id: string; type: "suggestion" | "report"; source: "agent" | "ia"; kind: string; value: string; phone: string | null; before: string | null;
  status: string; auto: boolean; at: string; resolvedAt: string | null; contactId: string; name: string; shownNow: string | null; profile: string | null; by: string | null;
};
const KIND: Record<string, string> = { name: "Nom", club: "Club", note: "Message", agent: "Représentant", verify: "Identité", phone: "Numéro erroné" };
const FB_STATUS: Record<string, string> = { open: "À traiter", approved: "Appliqué", rejected: "Rejeté", removed: "Numéro retiré", dismissed: "Numéro gardé" };
function showValue(s: { kind: string; value: string }): string {
  if (s.kind === "verify") { try { return JSON.parse(s.value).ok ? "C'est bien lui ✓" : "Pas lui ✗ (chercher un autre homonyme)"; } catch { return s.value; } }
  if (s.kind !== "agent") return s.value;
  try { const r = JSON.parse(s.value); return [r.agent, r.agency, r.officePhone, r.businessEmail, r.asOf ? `(${r.asOf})` : null].filter(Boolean).join(" · "); } catch { return s.value; }
}

/** Users' corrections and wrong-number reports: what to handle first, then what became of the rest. */
function UserFeedback() {
  const [items, setItems] = useState<Fb[] | null>(null);
  const [archivedAi, setArchivedAi] = useState(0);
  const [days, setDays] = useState(30);
  const [ia, setIa] = useState(false);
  const [n, setN] = useState(30);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const d = await api<{ items: Fb[]; archivedAi: number }>(`/api/admin/feedback?days=${days}${ia ? "&ia=1" : ""}`); setItems(d.items); setArchivedAi(d.archivedAi); } catch { setItems([]); }
  }, [days, ia]);
  useEffect(() => { void load(); }, [load]);
  const act = async (x: Fb, action: "approve" | "reject" | "edit" | "remove" | "dismiss") => {
    let value: string | undefined;
    if (action === "edit") {
      const v = prompt(x.kind === "club" ? `Club à afficher pour ${x.name} (vide ou « libre » = sans club) :` : `${KIND[x.kind] ?? x.kind} pour ${x.name} :`, x.value);
      if (v === null) return;
      value = v;
    }
    if (action === "remove" && !confirm(`Retirer le ${x.phone} de ${x.name} ?`)) return;
    setBusy(x.id);
    try {
      if (x.type === "report") await api(`/api/admin/reports/${x.contactId}`, { method: "POST", json: { phone: x.phone, action } });
      else await api(`/api/admin/suggestions/${x.id}`, { method: "POST", json: { action: action === "edit" ? "approve" : action, value } });
      await load();
    } finally { setBusy(null); }
  };
  const open = (items ?? []).filter((x) => x.status === "open");
  const done = (items ?? []).filter((x) => x.status !== "open");
  const what = (x: Fb) => (
    <>
      <span className="sub">{KIND[x.kind] ?? x.kind} :</span> <b className={x.type === "report" ? "mono" : undefined}>{x.type === "report" ? x.value : showValue(x)}</b>
      {x.kind === "club" && x.before && <div className="sub">Affiché alors : {x.before}{x.shownNow && x.shownNow !== x.before ? ` · aujourd'hui : ${x.shownNow}` : ""}</div>}
      {x.kind === "club" && x.profile && !["player", "ex_player", "unknown"].includes(x.profile) && <div className="sub">Pas un joueur : sert d&apos;indice de recherche, pas de club affiché.</div>}
    </>
  );
  const who = (x: Fb) => `${x.source === "ia" ? "IA (archive)" : x.by ?? "Utilisateur supprimé"} · ${new Date(x.at).toLocaleDateString("fr-FR")}`;
  return (
    <section className="card" style={open.length ? { borderLeft: "4px solid var(--accent, #2563eb)" } : undefined}>
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{ia ? "Archives des propositions IA" : "Retours des utilisateurs"}{open.length ? ` · ${open.length} à traiter` : ""}</h2>
        <span className="spacer" />
        {(archivedAi > 0 || ia) && <button className="link-btn" onClick={() => { setIa(!ia); setN(30); }}>{ia ? "Retour aux utilisateurs" : `Archives IA (${archivedAi})`}</button>}
        <select className="field" style={{ maxWidth: 130 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période">
          <option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option><option value={365}>1 an</option>
        </select>
      </div>
      {!items ? <p className="sub">Chargement…</p> : (
        <>
          {open.length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table>
                <thead><tr><th>Contact</th><th>Retour</th><th>De</th><th></th></tr></thead>
                <tbody>
                  {open.map((x) => (
                    <tr key={x.type + x.id}>
                      <td className="who">{x.name}</td>
                      <td>{what(x)}</td>
                      <td className="sub">{who(x)}</td>
                      <td className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                        {x.type === "report" ? (
                          <>
                            <button className="btn" disabled={busy === x.id} onClick={() => void act(x, "remove")}>Retirer le numéro</button>
                            <button className="btn ghost" disabled={busy === x.id} onClick={() => void act(x, "dismiss")}>Garder</button>
                          </>
                        ) : x.kind === "note" ? (
                          <button className="btn ghost" disabled={busy === x.id} onClick={() => void act(x, "reject")}>Lu</button>
                        ) : (
                          <>
                            <button className="btn" disabled={busy === x.id} onClick={() => void act(x, "approve")}>Appliquer</button>
                            <button className="btn ghost" disabled={busy === x.id} onClick={() => void act(x, "edit")}>Modifier…</button>
                            <button className="btn ghost" disabled={busy === x.id} onClick={() => void act(x, "reject")}>Rejeter</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {done.length === 0 ? (open.length === 0 && <p className="sub">Aucun retour sur la période. Les utilisateurs peuvent proposer une correction depuis chaque fiche.</p>) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Contact</th><th>Retour</th><th>De</th><th>Résultat</th></tr></thead>
                <tbody>
                  {done.slice(0, n).map((x) => (
                    <tr key={x.type + x.id}>
                      <td className="who">{x.name}</td>
                      <td>{what(x)}</td>
                      <td className="sub">{who(x)}</td>
                      <td className="sub" style={{ whiteSpace: "nowrap" }}>{FB_STATUS[x.status] ?? x.status}{x.auto ? " (auto)" : ""}{x.resolvedAt ? ` · ${new Date(x.resolvedAt).toLocaleDateString("fr-FR")}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {done.length > n && <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => setN(n + 100)}>Voir plus ({done.length - n})</button>}
            </div>
          )}
        </>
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
        <UserFeedback />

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
