"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dedupe, parseFile, parsePaste, type ParsedContact } from "@/lib/parse";
import type { AgentPlan, ContactResult, ContactRole } from "@/lib/types";
import { api } from "./adminApi";
import { AdminTopbar, planBadge } from "./AdminHome";
import { ContactBrowser, type TableRow } from "./ResultsTable";

type Contact = { enrichment?: import("@/lib/types").Enrichment | null; private?: boolean; id: string; name: string; label: string | null; role: ContactRole | null; phones: string[]; emails: string[]; birthYear: number | null; club: string | null; pinWikidata: string | null; pinAf: number | null; result: ContactResult | null; classifiedAt: string | null; lastError: string | null; unlocked: boolean };
type Code = { id: string; code_hint: string; kind: "quota" | "full"; quota: number | null; days: number | null; label: string | null; revoked: boolean; redeemed_at: string | null; created_at: string };
type Detail = { agent: { id: string; name: string; email: string | null; token: string; quotaExtra: number; fullUntil: string | null; lastViewAt: string | null }; plan: AgentPlan; contacts: Contact[]; codes: Code[] };

const BATCH = 15;

export default function AdminAgent({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tab, setTab] = useState<"file" | "paste">("paste");
  const [paste, setPaste] = useState("");
  const [staged, setStaged] = useState<ParsedContact[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [codeKind, setCodeKind] = useState<"quota" | "full">("quota");
  const [codeQty, setCodeQty] = useState(50);
  const [codeDays, setCodeDays] = useState(30);
  const [newCode, setNewCode] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setD(await api<Detail>(`/api/admin/agents/${id}`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const link = d && typeof window !== "undefined" ? `${location.origin}/a/${d.agent.token}` : "";

  const classify = useCallback(async (ids: string[], force: boolean, label: string) => {
    if (!ids.length) return;
    setBusy(label);
    setErr(null);
    setProgress(0);
    let failed = 0;
    for (let i = 0; i < ids.length; i += BATCH) {
      try {
        const r = await api<{ done: number; failed: number }>(`/api/admin/agents/${id}/classify`, { method: "POST", json: { ids: ids.slice(i, i + BATCH), force } });
        failed += r.failed;
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Erreur");
        break;
      }
      setProgress(Math.round(((i + BATCH) / ids.length) * 100));
      if ((i / BATCH) % 3 === 2) void load(); // show progress in the table
    }
    setBusy(null);
    setInfo(failed ? `${failed} contact(s) en échec (source indisponible) : relancez « Classer les nouveaux ».` : "Classement terminé.");
    await load();
  }, [id, load]);

  const importStaged = useCallback(async () => {
    setErr(null);
    try {
      const r = await api<{ added: number; skipped: number; ids: string[] }>(`/api/admin/agents/${id}/contacts`, { method: "POST", json: { contacts: staged } });
      setStaged([]);
      setPaste("");
      setInfo(`${r.added} contact(s) ajouté(s)${r.skipped ? `, ${r.skipped} doublon(s) ignoré(s)` : ""}.`);
      await load();
      await classify(r.ids, false, "Classement des nouveaux contacts");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    }
  }, [id, staged, load, classify]);

  const patchContact = useCallback(async (cid: string, body: Record<string, unknown>) => {
    setBusy("Mise à jour du contact");
    try {
      await api(`/api/admin/contacts/${cid}`, { method: "PATCH", json: body });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(null);
    }
  }, [load]);

  const enrich = useCallback(async (cid: string) => {
    setBusy("Recherche IA en cours…");
    setErr(null);
    try {
      type P = { matchedName: string | null; role: string | null; currentClub: string | null; birthYear: number | null; transfermarktUrl: string | null; confidence: string; notes: string | null; sources: string[] };
      const { proposal: p, qid } = await api<{ proposal: P; qid: string | null }>(`/api/admin/contacts/${cid}/enrich`, { method: "POST" });
      setBusy(null);
      const lines = [
        `Identité : ${p.matchedName ?? "?"} (confiance : ${p.confidence})`,
        p.role ? `Rôle : ${p.role}` : null,
        p.currentClub ? `Club actuel : ${p.currentClub}` : null,
        p.birthYear ? `Né en : ${p.birthYear}` : null,
        p.transfermarktUrl ? `Transfermarkt : ${p.transfermarktUrl}${qid ? "" : " (sans fiche Wikidata)"}` : "Transfermarkt : aucune fiche trouvée",
        p.notes ? `\n${p.notes}` : null,
        p.sources.length ? `\nSources : ${p.sources.join(" · ")}` : null,
      ].filter(Boolean).join("\n");
      if (!qid && !p.currentClub && !p.birthYear && !p.transfermarktUrl) { alert(lines); return; }
      if (!confirm(`${lines}\n\nAppliquer ${qid ? "cette fiche" : "ces indices (club, année)"} au contact ?`)) return;
      await api(`/api/admin/contacts/${cid}`, { method: "PATCH", json: { enrichment: p } });
      await patchContact(cid, qid ? { pinWikidataId: qid } : { club: p.currentClub, birthYear: p.birthYear });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
      setBusy(null);
    }
  }, [patchContact]);

  const rows: TableRow[] = useMemo(() => (d?.contacts ?? []).map((c) => ({
    id: c.id,
    name: c.name + (c.birthYear ? ` (${c.birthYear})` : ""),
    role: c.role,
    label: c.label,
    phones: c.phones,
    emails: c.emails,
    result: c.result,
    enrichment: c.enrichment,
    state: c.result ? "open" : c.lastError ? "error" : "pending",
    onPick: c.result?.category === "ambiguous" ? (cand) => void patchContact(c.id, cand.wikidataId ? { pinWikidataId: cand.wikidataId } : { pinApiFootballId: cand.apiFootballId }) : undefined,
    actions: (
      <div className="actions">
        {d?.plan.plan !== "full" && c.unlocked && <span className="sub" title="Visible par l'agent">👁</span>}
        {c.private && <span className="sub" title="Réservé aux membres en accès complet">🔒 équipe</span>}
        <button className="link-btn" onClick={() => void patchContact(c.id, { name: c.name })}>Rafraîchir</button>
        <button className="link-btn" onClick={() => void enrich(c.id)}>Enrichir (IA)</button>
        {(c.pinWikidata || c.pinAf) && <button className="link-btn" onClick={() => void patchContact(c.id, { pinWikidataId: null, pinApiFootballId: null })}>Désépingler</button>}
        <button className="link-btn danger" onClick={async () => { if (!confirm(`Supprimer ${c.name} ?`)) return; await api(`/api/admin/contacts/${c.id}`, { method: "DELETE" }); void load(); }}>Suppr.</button>
      </div>
    ),
  })), [d, patchContact, load, enrich]);
  const pendingIds = (d?.contacts ?? []).filter((c) => !c.result || c.lastError).map((c) => c.id);

  if (!d) return <><AdminTopbar /><main className="wrap">{err ? <div className="err">{err}</div> : <p className="sub">Chargement…</p>}</main></>;

  return (
    <>
      <AdminTopbar title={d.agent.name} />
      <main className="wrap">
        <div className="row" style={{ marginBottom: 16 }}>
          <h1 style={{ margin: 0, fontSize: 26, letterSpacing: "-0.02em" }}>{d.agent.name}</h1>
          {planBadge(d.plan)}
          <span className="spacer" />
          <a className="btn ghost" style={{ textDecoration: "none" }} href={link} target="_blank" rel="noopener noreferrer">Voir comme l'agent ↗</a>
        </div>

        <div className="grid2">
          <section className="card">
            <h2>Lien privé de l'agent</h2>
            <div className="row">
              <div className="secret">{link}</div>
              <button className="btn ghost" onClick={() => { void navigator.clipboard.writeText(link); setInfo("Lien copié."); }}>Copier</button>
            </div>
            <p className="sub" style={{ marginBottom: 0 }}>
              Envoyez ce lien à l'agent. {d.agent.lastViewAt ? `Dernière visite : ${new Date(d.agent.lastViewAt).toLocaleString("fr-FR")}.` : "Pas encore consulté."}{" "}
              <button className="link-btn danger" onClick={async () => { if (!confirm("Générer un nouveau lien ? L'ancien cessera de fonctionner.")) return; await api(`/api/admin/agents/${id}`, { method: "PATCH", json: { rotateToken: true } }); void load(); }}>Régénérer</button>
            </p>
          </section>

          <section className="card">
            <h2>Codes d'accès</h2>
            <div className="row">
              <select className="field" value={codeKind} onChange={(e) => setCodeKind(e.target.value as "quota" | "full")}>
                <option value="quota">Pack (contacts en plus)</option>
                <option value="full">Accès complet</option>
              </select>
              {codeKind === "quota"
                ? <input className="field" style={{ maxWidth: 110 }} type="number" min={1} value={codeQty} onChange={(e) => setCodeQty(Number(e.target.value))} aria-label="Nombre de contacts" />
                : <input className="field" style={{ maxWidth: 110 }} type="number" min={0} value={codeDays} onChange={(e) => setCodeDays(Number(e.target.value))} aria-label="Durée en jours (0 = illimitée)" title="Jours (0 = sans fin)" />}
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
        </div>

        <section className="card" style={{ marginTop: 16 }}>
          <h2>Ajouter au carnet partagé</h2>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "paste"} onClick={() => setTab("paste")}>Saisie / coller</button>
            <button role="tab" aria-selected={tab === "file"} onClick={() => setTab("file")}>Fichier</button>
          </div>
          {tab === "paste" ? (
            <>
              <textarea className="paste" placeholder={"Un contact par ligne. Année de naissance et club optionnels :\nAchraf Hakimi; 1998; PSG\nYoussef En-Nesyri, 1997"} value={paste} onChange={(e) => { setPaste(e.target.value); setStaged(dedupe(parsePaste(e.target.value))); }} />
            </>
          ) : (
            <div className="drop">
              <button className="btn ghost" onClick={() => fileRef.current?.click()}>Choisir un fichier</button>
              <div className="formats">.csv · .xlsx · .vcf (export contacts iPhone / Android / Google)</div>
              <input ref={fileRef} type="file" accept=".csv,.xlsx,.vcf,.vcard,.txt,.tsv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setStaged(await parseFile(f)); } catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); } e.target.value = ""; }} />
            </div>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <span className="count">{staged.length} contact(s) prêt(s) à ajouter</span>
            <span className="spacer" />
            <button className="btn green" disabled={!staged.length || Boolean(busy)} onClick={() => void importStaged()}>Ajouter et classer</button>
          </div>
        </section>

        <section className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Carnet partagé ({d.contacts.length})</h2>
            <span className="spacer" />
            <button className="btn ghost" disabled={Boolean(busy) || !pendingIds.length} onClick={() => void classify(pendingIds, false, "Classement des nouveaux contacts")}>Classer les nouveaux ({pendingIds.length})</button>
            <button className="btn ghost" disabled={Boolean(busy) || !d.contacts.length} onClick={() => { if (confirm("Rafraîchir tous les statuts ? (consomme le quota API)")) void classify(d.contacts.map((c) => c.id), true, "Rafraîchissement des statuts"); }}>Rafraîchir tout</button>
          </div>
          {busy && <><div className="sub">{busy}…</div><div className="progress"><div style={{ width: `${Math.min(progress, 100)}%` }} /></div></>}
          {info && !busy && <div className="ok">{info}</div>}
          {err && <div className="err">{err}</div>}
          <div style={{ marginTop: 12 }}>
            <ContactBrowser rows={rows} admin />
          </div>
        </section>
      </main>
    </>
  );
}
