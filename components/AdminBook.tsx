"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dedupe, parseFile, parsePaste, type ParsedContact } from "@/lib/parse";
import type { ContactResult, ContactRole } from "@/lib/types";
import { api } from "./adminApi";
import { AdminTopbar } from "./AdminHome";
import { ContactBrowser, type TableRow } from "./ResultsTable";

type Contact = {
  org?: import("@/lib/clubs").Org | null;
  news?: import("@/lib/news").NewsItem[] | null; verified?: { ok: boolean; qid: string | null; by: string | null; at: string } | null; representation?: import("@/lib/types").Representation | null; importer?: string | null; unlocks?: number; enrichment?: import("@/lib/types").Enrichment | null; clubOverride?: import("@/lib/override").ClubOverride | null; private?: boolean; id: string; name: string; label: string | null; role: ContactRole | null; phones: string[]; emails: string[]; birthYear: number | null; club: string | null; pinWikidata: string | null; pinAf: number | null; result: ContactResult | null; classifiedAt: string | null; lastError: string | null; unlocked: boolean };
type _Code = { id: string; code_hint: string; kind: "quota" | "full"; quota: number | null; days: number | null; label: string | null; revoked: boolean; redeemed_at: string | null; created_at: string };
type Detail = { contacts: Contact[]; ai?: boolean };

const BATCH = 15;

export default function AdminBook() {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tab, setTab] = useState<"file" | "paste">("paste");
  const [paste, setPaste] = useState("");
  const [staged, setStaged] = useState<ParsedContact[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [teamOnly, setTeamOnly] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setD(await api<Detail>("/api/admin/contacts"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);


  const classify = useCallback(async (ids: string[], force: boolean, label: string) => {
    if (!ids.length) return;
    setBusy(label);
    setErr(null);
    setProgress(0);
    let failed = 0;
    for (let i = 0; i < ids.length; i += BATCH) {
      try {
        const r = await api<{ done: number; failed: number }>("/api/admin/contacts/classify", { method: "POST", json: { ids: ids.slice(i, i + BATCH), force } });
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
  }, [load]);

  const importStaged = useCallback(async () => {
    setErr(null);
    try {
      const r = await api<{ added: number; merged: number; skipped: number; ids: string[] }>("/api/admin/contacts", { method: "POST", json: { contacts: staged, private: teamOnly } });
      setStaged([]);
      setPaste("");
      setInfo(`${r.added} contact(s) ajouté(s)${r.merged ? `, ${r.merged} déjà présent(s) complété(s)` : ""}${r.skipped - r.merged > 0 ? `, ${r.skipped - r.merged} ignoré(s)` : ""}${teamOnly ? " · réservés à l'équipe" : ""}.`);
      await load();
      await classify(r.ids, false, "Classement des nouveaux contacts");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    }
  }, [staged, load, classify, teamOnly]);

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
    representation: c.representation,
    news: c.news,
    org: c.org,
    verified: c.verified,
    team: c.private,
    state: c.result ? "open" : c.lastError ? "error" : "pending",
    onPick: c.result?.category === "ambiguous" ? (cand) => void patchContact(c.id, cand.wikidataId ? { pinWikidataId: cand.wikidataId } : { pinApiFootballId: cand.apiFootballId }) : undefined,
    actions: (
      <div className="actions">
        {c.unlocks ? <span className="sub" title="Débloqué par des utilisateurs en essai / pack">👁 {c.unlocks}</span> : null}
        {c.importer && <span className="sub" title="Importé par">↧ {c.importer}</span>}
        <button className="link-btn" onClick={() => void patchContact(c.id, { private: !c.private })}>{c.private ? "Ouvrir à tous" : "Réserver à l'équipe"}</button>
        <button className="link-btn" onClick={() => void patchContact(c.id, { name: c.name })}>Rafraîchir</button>
        {d?.ai && <button className="link-btn" onClick={() => void enrich(c.id)}>Enrichir (IA)</button>}
        {c.result && ["player", "ex_player", "unknown"].includes(c.result.profile ?? "") && (
          <button className="link-btn" onClick={() => {
            const v = prompt(`Club actuel de ${c.name} (laisser vide ou « libre » si sans club).\nLa correction reste affichée jusqu'à ce qu'API-Football enregistre un transfert plus récent.`, c.clubOverride?.club ?? c.result?.currentClub ?? "");
            if (v !== null) void patchContact(c.id, { clubOverride: v });
          }}>Corriger le club</button>
        )}
        {c.clubOverride && <button className="link-btn" title={`Corrigé le ${new Date(c.clubOverride.at).toLocaleDateString("fr-FR")}`} onClick={() => void patchContact(c.id, { clubOverride: null })}>Annuler la correction</button>}
        {(c.pinWikidata || c.pinAf) && <button className="link-btn" onClick={() => void patchContact(c.id, { pinWikidataId: null, pinApiFootballId: null })}>Désépingler</button>}
        <button className="link-btn danger" onClick={async () => { if (!confirm(`Supprimer ${c.name} ?`)) return; await api(`/api/admin/contacts/${c.id}`, { method: "DELETE" }); void load(); }}>Suppr.</button>
      </div>
    ),
  })), [d, patchContact, load, enrich]);
  const pendingIds = (d?.contacts ?? []).filter((c) => !c.result || c.lastError).map((c) => c.id);

  const bulkAct = async (ids: string[], action: "private" | "public" | "delete", clear: () => void) => {
    if (!ids.length) return;
    const label = action === "delete" ? "Supprimer définitivement" : action === "private" ? "Réserver à l'équipe" : "Ouvrir à tous";
    if (!confirm(`${label} : ${ids.length} contact(s) ?`)) return;
    try { const r = await api<{ done: number }>("/api/admin/contacts/bulk", { method: "POST", json: { ids, action } }); setInfo(`${r.done} contact(s) mis à jour.`); clear(); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
  };

  if (!d) return <><AdminTopbar title="Carnet partagé" /><main className="wrap">{err ? <div className="err">{err}</div> : <p className="sub">Chargement…</p>}</main></>;
  const nTeam = d.contacts.filter((c) => c.private).length;

  return (
    <>
      <AdminTopbar title="Carnet partagé" />
      <main className="wrap">
        <div className="row" style={{ marginBottom: 16 }}>
          <h1 style={{ margin: 0, fontSize: 26, letterSpacing: "-0.02em" }}>Carnet partagé</h1>
          <span className="sub">{d.contacts.length.toLocaleString("fr-FR")} contacts · {nTeam} réservés à l'équipe · partagé avec tous les utilisateurs selon leur accès</span>
        </div>

        <section className="card">
          <h2>Ajouter des contacts</h2>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "file"} onClick={() => setTab("file")}>Fichier (.vcf, .csv, .xlsx)</button>
            <button role="tab" aria-selected={tab === "paste"} onClick={() => setTab("paste")}>Saisie / coller</button>
          </div>
          {tab === "paste" ? (
            <textarea className="paste" placeholder={"Un contact par ligne. Année de naissance et club optionnels :\nAchraf Hakimi; 1998; PSG\nYoussef En-Nesyri, 1997"} value={paste} onChange={(e) => { setPaste(e.target.value); setStaged(dedupe(parsePaste(e.target.value))); }} />
          ) : (
            <div className={`drop`} onDragOver={(e) => e.preventDefault()} onDrop={async (e) => {
              e.preventDefault();
              const files = [...e.dataTransfer.files];
              try { const all = (await Promise.all(files.map((f) => parseFile(f)))).flat(); setStaged(dedupe([...staged, ...all])); } catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); }
            }}>
              <strong>Glissez un ou plusieurs fichiers ici</strong> ou{" "}
              <button className="btn ghost" onClick={() => fileRef.current?.click()}>Choisir</button>
              <div className="formats">.vcf (contacts iPhone / Android / WhatsApp) · .csv · .xlsx · plusieurs fichiers acceptés</div>
              <input ref={fileRef} type="file" multiple accept=".csv,.xlsx,.vcf,.vcard,.txt,.tsv" hidden onChange={async (e) => {
                const files = [...(e.target.files ?? [])];
                try { const all = (await Promise.all(files.map((f) => parseFile(f)))).flat(); setStaged(dedupe([...staged, ...all])); } catch (x) { setErr(x instanceof Error ? x.message : "Erreur"); }
                e.target.value = "";
              }} />
            </div>
          )}
          {staged.length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary className="sub">Aperçu : {staged.slice(0, 6).map((c) => c.name).join(", ")}{staged.length > 6 ? "…" : ""}</summary>
              <ul className="cands">{staged.slice(0, 100).map((c, i) => <li key={i}>{c.name}{c.label && c.label !== c.name ? <span className="muted-text"> · {c.label}</span> : null}{(c as { phones?: string[] }).phones?.length ? <span className="mono muted-text"> · {(c as { phones?: string[] }).phones!.join(", ")}</span> : null}</li>)}</ul>
            </details>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <span className="count">{staged.length} contact(s) prêt(s)</span>
            <label className="sub" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={teamOnly} onChange={(e) => setTeamOnly(e.target.checked)} /> Réserver à l'équipe 🔒</label>
            <span className="spacer" />
            {staged.length > 0 && <button className="btn ghost" onClick={() => { setStaged([]); setPaste(""); }}>Vider</button>}
            <button className="btn green" disabled={!staged.length || Boolean(busy)} onClick={() => void importStaged()}>Ajouter et classer</button>
          </div>
          <p className="sub" style={{ marginBottom: 0 }}>Les doublons (même nom) ne sont pas recréés : leurs nouveaux numéros sont ajoutés au contact existant.</p>
        </section>

        <section className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Contacts</h2>
            <span className="spacer" />
            <button className="btn ghost" disabled={Boolean(busy) || !pendingIds.length} onClick={() => void classify(pendingIds, false, "Classement des nouveaux contacts")}>Classer les nouveaux ({pendingIds.length})</button>
            {d?.ai && <button className="btn ghost" disabled={Boolean(busy)} onClick={async () => {
              if (!confirm("Revérifier sur le web le club actuel de tous les joueurs ? (~1 cent par joueur, quelques minutes)")) return;
              setErr(null); let changed = 0, n = 0;
              try {
                for (;;) {
                  const r = await api<{ results: Array<{ before?: string | null; after?: string | null }>; remaining: number }>("/api/admin/clubcheck", { method: "POST", json: { days: 1, limit: 5 } });
                  n += r.results.length; changed += r.results.filter((x) => x.after && x.after !== x.before).length;
                  setBusy(`Vérification des clubs : ${n} joueur(s), ${changed} corrigé(s), ${r.remaining} restant(s)`);
                  if (!r.results.length || r.remaining === 0) break;
                }
              } catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
              setBusy(null); setInfo(`${n} joueur(s) vérifié(s), ${changed} club(s) corrigé(s).`); await load();
            }}>Revérifier les clubs</button>}
          </div>
          {busy && <><div className="sub">{busy}…</div><div className="progress"><div style={{ width: `${Math.min(progress, 100)}%` }} /></div></>}
          {info && !busy && <div className="ok">{info}</div>}
          {err && <div className="err">{err}</div>}
          <div style={{ marginTop: 12 }}>
            <ContactBrowser rows={rows} admin onVerify={async (cid, isOk) => { await api(`/api/admin/contacts/${cid}/verify`, { method: "POST", json: { ok: isOk } }); await load(); }} bulk={(ids, clear) => (
              <>
                <button className="btn ghost" disabled={!ids.length} onClick={() => void bulkAct(ids, "private", clear)}>🔒 Réserver à l'équipe</button>
                <button className="btn ghost" disabled={!ids.length} onClick={() => void bulkAct(ids, "public", clear)}>Ouvrir à tous</button>
                <button className="btn ghost" disabled={!ids.length} onClick={() => { if (ids.length) void classify(ids, true, "Rafraîchissement").then(clear); }}>Rafraîchir</button>
                <button className="btn ghost danger" disabled={!ids.length} onClick={() => void bulkAct(ids, "delete", clear)}>Supprimer</button>
              </>
            )} />
          </div>
        </section>
      </main>
    </>
  );
}
