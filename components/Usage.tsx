"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./adminApi";

type U = { id: string; name: string; lastSeen: string | null; termsAt: string | null; visits: number; seconds: number; activeDays: number; searches: number; filters: number; reveals: number; revealedContacts: number; reached: number; profiles: number; feedback: number; blocked: number };

function dur(s: number): string {
  if (!s) return "—";
  if (s < 60) return "< 1 min";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}
function ago(iso: string | null): string {
  if (!iso) return "jamais";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return "en ligne";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

/** Usage per user: one line each, every user listed (even those who never came). */
export function Usage() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState<{ users: U[]; anon: { landing: number; invalid: number } } | null>(null);
  const load = useCallback(async () => { try { setD(await api(`/api/admin/usage?days=${days}`)); } catch { setD({ users: [], anon: { landing: 0, invalid: 0 } }); } }, [days]);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Utilisation</h2>
        {d && <span className="sub">Page d&apos;accueil : {d.anon.landing} visite(s) · {d.anon.invalid} lien(s) invalide(s)</span>}
        <span className="spacer" />
        <select className="field" style={{ maxWidth: 140 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période">
          <option value={1}>24 h</option><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option><option value={365}>1 an</option>
        </select>
        <button className="btn ghost" onClick={() => void load()}>Actualiser</button>
      </div>
      {!d ? <p className="sub">Chargement…</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Utilisateur</th><th title="Conditions d'accès acceptées">Conditions</th><th>Dernière visite</th><th title="Visites (nouvelle visite après 15 min d'inactivité)">Visites</th><th title="Jours avec au moins une visite">Jours</th><th>Temps</th>
              <th>Recherches</th><th title="Numéros affichés (contacts différents)">Numéros</th><th title="Appels, WhatsApp, e-mails">Contactés</th><th className="hide-sm">Transfermarkt</th><th className="hide-sm">Retours</th><th className="hide-sm" title="Limite atteinte ou appareil refusé">Bloqués</th>
            </tr></thead>
            <tbody>
              {d.users.map((u) => (
                <tr key={u.id}>
                  <td className="who"><a href={`/admin/agents/${u.id}`}>{u.name}</a></td>
                  <td className="sub" style={{ whiteSpace: "nowrap" }} title={u.termsAt ? new Date(u.termsAt).toLocaleString("fr-FR") : "Pas encore acceptées"}>{u.termsAt ? `✓ ${new Date(u.termsAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}` : "⚠ non"}</td>
                  <td className="sub" style={{ whiteSpace: "nowrap" }}>{ago(u.lastSeen)}</td>
                  <td className="mono">{u.visits}</td>
                  <td className="mono">{u.activeDays}</td>
                  <td className="mono" style={{ whiteSpace: "nowrap" }}>{dur(u.seconds)}</td>
                  <td className="mono">{u.searches + u.filters}</td>
                  <td className="mono">{u.reveals}{u.revealedContacts && u.revealedContacts !== u.reveals ? <span className="sub"> ({u.revealedContacts})</span> : null}</td>
                  <td className="mono">{u.reached}</td>
                  <td className="mono hide-sm">{u.profiles}</td>
                  <td className="mono hide-sm">{u.feedback}</td>
                  <td className="mono hide-sm">{u.blocked || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
