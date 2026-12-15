"use client";

import { useMemo, useState } from "react";
import { ROLE_LABEL } from "@/lib/roles";
import type { Category, ContactResult, ContactRole, Profile } from "@/lib/types";

export const CATEGORY_LABEL: Record<Category, string> = {
  tm_profile: "Fiche Transfermarkt",
  to_verify: "À vérifier",
  ambiguous: "Homonymes",
  player_no_tm: "Joueur sans fiche TM",
  not_found: "Sans fiche trouvée",
};
export const PROFILE_LABEL: Record<Profile, string> = {
  player: "Joueur en activité",
  coach: "Entraîneur en poste",
  official: "Dirigeant en poste",
  ex_player: "Ancien joueur",
  deceased: "Décédé",
  unknown: "Statut non daté",
};
const ORDER: Record<Category, number> = { tm_profile: 0, to_verify: 1, ambiguous: 2, player_no_tm: 3, not_found: 4 };
const PAGE = 60;

export type TableRow = {
  id: string;
  name: string;
  role?: ContactRole | null;
  label?: string | null;
  phones?: string[];
  emails?: string[];
  result?: ContactResult | null;
  /** "locked" = behind the paywall, "pending" = not classified yet, "error" = last run failed */
  state: "open" | "locked" | "pending" | "error";
  actions?: React.ReactNode;
  onPick?: (c: NonNullable<ContactResult["candidates"]>[number]) => void;
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function rank(r: TableRow) {
  return r.result && r.state === "open" ? ORDER[r.result.category] : r.state === "locked" ? 6 : 7;
}

/** Tiles + search + filters + paged table. Used by the agent portal and the back office. */
export function ContactBrowser({ rows, admin = false, exportName }: { rows: TableRow[]; admin?: boolean; exportName: string }) {
  const [cat, setCat] = useState<Category | "all">("all");
  const [role, setRole] = useState<ContactRole | "">("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);

  const counts = useMemo(() => {
    const c: Record<Category, number> = { tm_profile: 0, to_verify: 0, ambiguous: 0, player_no_tm: 0, not_found: 0 };
    for (const r of rows) if (r.result && r.state === "open") c[r.result.category]++;
    return c;
  }, [rows]);
  const roles = useMemo(() => [...new Set(rows.map((r) => r.role).filter(Boolean))] as ContactRole[], [rows]);
  const filtered = useMemo(() => {
    const f = fold(q.trim());
    return rows
      .filter((r) => (cat === "all" || (r.state === "open" && r.result?.category === cat)) && (!role || r.role === role))
      .filter((r) => !f || fold([r.name, r.label ?? "", ...(r.phones ?? []), ...(r.emails ?? []), r.result?.matchedName ?? "", r.result?.currentClub ?? "", r.result?.statusText ?? ""].join(" ")).includes(f))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "fr"));
  }, [rows, cat, role, q]);
  const shown = filtered.slice(0, limit);
  const reset = () => setLimit(PAGE);

  return (
    <>
      <div className="tiles">
        <button className="tile" aria-pressed={cat === "all"} onClick={() => { setCat("all"); reset(); }}><div className="n">{rows.length}</div><div className="l">Tous les contacts</div></button>
        {(Object.keys(CATEGORY_LABEL) as Category[]).filter((k) => k !== "player_no_tm" || counts[k]).map((k) => (
          <button key={k} className="tile" aria-pressed={cat === k} onClick={() => { setCat(cat === k ? "all" : k); reset(); }}><div className="n">{counts[k]}</div><div className="l">{CATEGORY_LABEL[k]}</div></button>
        ))}
      </div>
      <div className="row filters">
        <input className="field" type="search" placeholder="Chercher un nom, un club…" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} aria-label="Chercher" />
        {roles.length > 1 && (
          <select className="field" value={role} onChange={(e) => { setRole(e.target.value as ContactRole | ""); reset(); }} aria-label="Rôle">
            <option value="">Tous rôles</option>
            {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        )}
        <span className="count">{filtered.length} contact{filtered.length > 1 ? "s" : ""}</span>
        <button className="btn ghost" onClick={() => exportCsv(filtered, exportName)}>Exporter CSV</button>
      </div>
      <ResultsTable rows={shown} admin={admin} />
      {filtered.length > limit && <button className="btn ghost more" onClick={() => setLimit(limit + PAGE * 2)}>Afficher plus ({filtered.length - limit} restants)</button>}
    </>
  );
}

function ContactInfo({ r }: { r: TableRow }) {
  if (!r.phones?.length && !r.emails?.length) return null;
  return (
    <div className="contact-info">
      {r.phones?.map((p) => {
        const digits = p.replace(/\D/g, "");
        return (
          <span key={p} className="ci">
            <a href={`tel:${p}`}>{p}</a>
            {p.startsWith("+") && <a className="wa" href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          </span>
        );
      })}
      {r.emails?.map((e) => <span key={e} className="ci"><a href={`mailto:${e}`}>{e}</a></span>)}
    </div>
  );
}

function Links({ r }: { r: TableRow }) {
  const x = r.result!;
  if (x.transfermarktUrl) {
    return (
      <>
        <a className="tm-link" href={x.transfermarktUrl} target="_blank" rel="noopener noreferrer">Voir la fiche ↗</a>
        {x.transfermarktUrl2 && <div className="sub"><a href={x.transfermarktUrl2} target="_blank" rel="noopener noreferrer">autre fiche (joueur / entraîneur)</a></div>}
      </>
    );
  }
  if (x.candidates?.length) {
    return (
      <ul className="cands">
        {x.candidates.map((c, i) => (
          <li key={i}>
            {c.transfermarktUrl ? <a href={c.transfermarktUrl} target="_blank" rel="noopener noreferrer">{c.name}</a> : c.name}
            {c.birthDate ? ` · ${c.birthDate.slice(0, 4)}` : ""}{c.club ? ` · ${c.club}` : ""}
            {r.onPick && <> <button className="link-btn" onClick={() => r.onPick!(c)}>C'est lui</button></>}
          </li>
        ))}
      </ul>
    );
  }
  return <span className="sub">—</span>;
}

export function ResultsTable({ rows, admin = false }: { rows: TableRow[]; admin?: boolean }) {
  if (!rows.length) return <p className="sub">Aucun contact ne correspond.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Contact</th>
            <th>Catégorie</th>
            <th>Statut actuel</th>
            <th>Club / équipe</th>
            <th>Transfermarkt</th>
            {admin && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const x = r.state === "open" ? r.result : null;
            const meta = [r.role && r.role !== "unknown" ? ROLE_LABEL[r.role] : null, x?.age ? `${x.age} ans` : null, x?.nationality].filter(Boolean).join(" · ");
            if (!x) {
              return (
                <tr key={r.id} className={r.state === "locked" ? "locked" : ""}>
                  <td className="who"><div>{r.name}</div>{r.role && r.role !== "unknown" && <div className="sub">{ROLE_LABEL[r.role]}</div>}</td>
                  <td colSpan={4} className="lock">{r.state === "locked" ? "🔒 Débloquez avec un code d'accès" : r.state === "error" ? "Source indisponible, relancer" : "Vérification en cours"}</td>
                  {admin && <td>{r.actions}</td>}
                </tr>
              );
            }
            return (
              <tr key={r.id}>
                <td className="who">
                  <div>{r.name}</div>
                  {x.matchedName && fold(x.matchedName) !== fold(r.name) && <div className="sub">= {x.matchedName}</div>}
                  {meta && <div className="sub">{meta}</div>}
                  {r.label && fold(r.label) !== fold(r.name) && <div className="sub label">{r.label}</div>}
                  <ContactInfo r={r} />
                </td>
                <td data-label="Catégorie">
                  <span className={`pill ${x.category}`}>{CATEGORY_LABEL[x.category]}</span>
                  {x.confidenceLabel && <div className="sub">{x.confidenceLabel}</div>}
                </td>
                <td data-label="Statut">
                  {x.statusText ? <div>{x.statusText}</div> : <span className="sub">—</span>}
                  {x.profile && <div className="sub">{PROFILE_LABEL[x.profile]} · {new Date(x.statusCheckedAt).toLocaleDateString("fr-FR")}</div>}
                </td>
                <td data-label="Club">{x.currentClub ?? <span className="sub">—</span>}{x.since && <div className="sub">depuis {x.since}</div>}</td>
                <td data-label="Transfermarkt"><Links r={r} />{admin && x.note && <div className="sub">{x.note}</div>}</td>
                {admin && <td>{r.actions}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCsv(rows: TableRow[], filename: string) {
  const header = ["Contact", "Téléphone(s)", "E-mail(s)", "Libellé carnet", "Rôle", "Catégorie", "Profil", "Statut actuel", "Club / équipe", "Depuis", "Identifié comme", "Âge", "Nationalité", "Poste", "Fiche Transfermarkt", "Autre fiche", "Confiance", "Mis à jour"];
  const lines = rows
    .filter((r) => r.state === "open" && r.result)
    .map((r) => {
      const x = r.result!;
      return [
        r.name, (r.phones ?? []).join(" | "), (r.emails ?? []).join(" | "), r.label, r.role ? ROLE_LABEL[r.role] : "", CATEGORY_LABEL[x.category], x.profile ? PROFILE_LABEL[x.profile] : "", x.statusText, x.currentClub, x.since,
        x.matchedName, x.age, x.nationality, x.position,
        x.transfermarktUrl ?? (x.candidates ?? []).map((c) => c.transfermarktUrl).filter(Boolean).join(" | "), x.transfermarktUrl2, x.confidenceLabel,
        new Date(x.statusCheckedAt).toLocaleDateString("fr-FR"),
      ].map(csvEscape).join(";");
    });
  const blob = new Blob(["﻿" + [header.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
