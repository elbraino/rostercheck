"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AgentView } from "@/lib/types";
import { ContactBrowser, type TableRow } from "./ResultsTable";
import { InstallHint } from "./InstallHint";

function planText(v: AgentView): React.ReactNode {
  const p = v.plan;
  if (p.plan === "team") return <><b>Accès équipe</b> · {p.total} contacts</>;
  if (p.plan === "full") {
    const until = p.fullUntil && new Date(p.fullUntil).getFullYear() < 2100 ? ` · jusqu'au ${new Date(p.fullUntil).toLocaleDateString("fr-FR")}` : "";
    return <><b>Accès complet</b>{until}</>;
  }
  return <><span className="hide-sm">{p.plan === "trial" ? "Essai gratuit · " : "Pack · "}</span><b>{p.visible}</b> / {p.total} contacts</>;
}

/** Faint, repeated name of the user over the page: a screenshot that leaks says who it came from. */
function Watermark({ text }: { text: string }) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='180'><text x='0' y='100' transform='rotate(-24 160 90)' font-family='sans-serif' font-size='15' fill='%230f1d17' fill-opacity='0.06'>${text.replace(/[<>&'"]/g, "")}</text></svg>`;
  return <div aria-hidden="true" className="watermark" style={{ backgroundImage: `url("data:image/svg+xml;utf8,${svg}")` }} />;
}

export default function AgentPortal({ token }: { token: string }) {
  const [view, setView] = useState<AgentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, { phones: string[]; emails: string[] }>>({});
  const [errCode, setErrCode] = useState<number | null>(null);
  const [terms, setTerms] = useState<{ version: string; title: string; items: { h: string; p: string }[]; name: string } | null>(null);
  const [agree, setAgree] = useState(false);
  const [refused, setRefused] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/agent/${encodeURIComponent(token)}`, { cache: "no-store" });
      const d = await res.json();
      if (!res.ok) { setErrCode(res.status); throw new Error(d.error ?? "Erreur"); }
      if (d.needsTerms) { setTerms({ ...d.needsTerms, name: d.agent?.name ?? "" }); setView(null); return; }
      setTerms(null);
      setView(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Service indisponible.");
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);
  // Time spent: heartbeat every minute while the page is open and visible.
  const ready = view !== null;
  useEffect(() => {
    if (!ready) return;
    const url = `/api/agent/${encodeURIComponent(token)}/event`;
    const ping = () => { if (document.visibilityState === "visible") void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ping" }), keepalive: true }).catch(() => undefined); };
    const t = setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", ping); };
  }, [ready, token]);

  const redeem = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/agent/${encodeURIComponent(token)}/redeem`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Code refusé.");
      setCode("");
      setMsg({ ok: true, text: "Code activé." });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Code refusé." });
    } finally {
      setBusy(false);
    }
  }, [code, token, load]);

  const rows: TableRow[] = useMemo(
    () => (view?.contacts ?? []).map((c) => ({ id: c.id, name: c.name, role: c.role, label: c.label, phones: revealed[c.id]?.phones ?? [], emails: revealed[c.id]?.emails ?? [], masked: c.masked ?? null, result: c.result, enrichment: c.enrichment, representation: c.representation, news: c.news ?? null, org: c.org ?? null, verified: c.verified, state: c.locked ? "locked" : c.result ? "open" : "pending" })),
    [view, revealed],
  );
  const lockedCount = rows.filter((r) => r.state === "locked").length;

  if (error && errCode === 403) return <main className="wrap"><div className="card"><h2>Appareil non autorisé</h2><p className="sub">{error}</p></div></main>;
  const answer = async (accept: boolean) => {
    if (!terms) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/agent/${encodeURIComponent(token)}/accept`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: terms.version, accept }) });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error ?? "Erreur"); }
      if (accept) await load(); else setRefused(true);
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Erreur" }); } finally { setBusy(false); }
  };
  if (terms) return (
    <main className="wrap terms-gate">
      <div className="brand" style={{ marginBottom: 14 }}><span className="brand-mark" /> Mercato.help</div>
      <section className="card" role="dialog" aria-modal="true" aria-labelledby="terms-h">
        {refused ? (<>
          <h2 id="terms-h">Accès non activé</h2>
          <p className="sub">Vous avez refusé les conditions : le carnet reste fermé. Vous pouvez revenir sur ce lien à tout moment pour les accepter.</p>
          <button className="btn ghost" onClick={() => setRefused(false)}>Relire les conditions</button>
        </>) : (<>
          <h2 id="terms-h">⚠ {terms.title}</h2>
          <p className="sub" style={{ marginTop: 0 }}>{terms.name ? <><b>{terms.name}</b>, l</> : "L"}isez et acceptez ces conditions pour ouvrir le carnet.</p>
          <ol className="terms-list">{terms.items.map((t) => <li key={t.h}><b>{t.h}.</b> {t.p}</li>)}</ol>
          <label className="terms-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> J&apos;ai lu ces conditions et je m&apos;engage à les respecter.</label>
          {msg && !msg.ok && <div className="err">{msg.text}</div>}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" disabled={!agree || busy} onClick={() => void answer(true)}>Accepter et accéder</button>
            <button className="btn ghost" disabled={busy} onClick={() => void answer(false)}>Refuser</button>
          </div>
          <p className="sub" style={{ marginBottom: 0, fontSize: 12 }}>Votre acceptation est enregistrée (date, appareil). Version du {new Date(terms.version).toLocaleDateString("fr-FR")}.</p>
        </>)}
      </section>
    </main>
  );
  if (error) return <main className="wrap"><div className="card"><h2>Lien invalide ou expiré</h2><p className="sub">{error} Contactez votre interlocuteur pour obtenir un nouveau lien.</p></div></main>;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand"><span className="brand-mark" /> Mercato.help <small className="hide-sm">{view?.agent.name ?? ""}</small></div>
          <div className="plan">{view ? planText(view) : "…"}</div>
        </div>
      </header>
      <main className="wrap">
        <InstallHint />
        <section className="hero">
          <h1>Votre carnet, classé et à jour</h1>
          <p>Chaque contact est rapproché de sa fiche Transfermarkt quand elle existe, avec le statut le plus récent : club actuel, dernier transfert, blessure.</p>
        </section>

        {view && lockedCount > 0 && (
          <section className="card paywall">
            <h2>{lockedCount} {lockedCount > 1 ? "contacts restent verrouillés" : "contact reste verrouillé"}</h2>
            <p className="sub" style={{ marginTop: 0 }}>Entrez votre code d'accès : un code « pack » débloque un nombre de contacts supplémentaires, un code « accès complet » ouvre tout le carnet avec mise à jour quotidienne des statuts.</p>
            <div className="row">
              <input aria-label="Code d'accès" placeholder="RC-XXXX-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && code.trim().length >= 8 && void redeem()} />
              <button className="btn" disabled={busy || code.trim().length < 8} onClick={() => void redeem()}>Activer</button>
            </div>
            {msg && <div className={msg.ok ? "ok" : "err"}>{msg.text}</div>}
            {view.salesContact && <p className="sub" style={{ marginBottom: 0 }}>Pas encore de code ? <a href={`mailto:${view.salesContact}?subject=${encodeURIComponent("RosterCheck : code d'accès")}`}>Demandez-le ici</a>.</p>}
          </section>
        )}
        {msg?.ok && lockedCount === 0 && <div className="ok" style={{ marginBottom: 12 }}>{msg.text}</div>}

        <section className="card">
          {!view ? (
            <p className="sub">Chargement…</p>
          ) : rows.length === 0 ? (
            <p className="sub">Votre carnet est en cours de préparation. Revenez un peu plus tard.</p>
          ) : (
            <>
              <Watermark text={`${view.agent.name} · ${new Date().toLocaleDateString("fr-FR")}`} />
              <ContactBrowser rows={rows} onReveal={async (contactId) => {
                const res = await fetch(`/api/agent/${encodeURIComponent(token)}/reveal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId }) });
                const d = await res.json();
                if (!res.ok) throw new Error(d.error ?? "Indisponible");
                setRevealed((x) => ({ ...x, [contactId]: { phones: d.phones, emails: d.emails } }));
              }} onVerify={async (contactId, isOk) => {
                const res = await fetch(`/api/agent/${encodeURIComponent(token)}/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId, ok: isOk }) });
                if (!res.ok) throw new Error("verify failed");
                const d = await res.json();
                if (d.applied) await load();
              }} onTrack={(kind, contactId, detail) => {
                const body = JSON.stringify({ kind, contactId, detail });
                const url = `/api/agent/${encodeURIComponent(token)}/event`;
                if (!navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }))) void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
              }} onReport={async (contactId, phone) => {
                const res = await fetch(`/api/agent/${encodeURIComponent(token)}/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId, phone }) });
                if (!res.ok) throw new Error("report failed");
              }} onSuggest={async (contactId, items) => {
                const res = await fetch(`/api/agent/${encodeURIComponent(token)}/suggest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId, items }) });
                if (!res.ok) throw new Error("suggest failed");
              }} />
            </>
          )}
        </section>
      </main>
    </>
  );
}
