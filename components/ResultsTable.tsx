"use client";

import { verifyLevel } from "@/lib/verifyLevel";
import { contactCountry } from "@/lib/countries";
import { useEffect, useMemo, useState } from "react";
import { ROLE_LABEL } from "@/lib/roles";
import type { Category, ContactResult, ContactRole, Profile } from "@/lib/types";

export const PROFILE_LABEL: Record<Profile, string> = {
  player: "Joueur en activité",
  coach: "Entraîneur en poste",
  official: "Dirigeant en poste",
  ex_player: "Ancien joueur",
  deceased: "Décédé",
  unknown: "Statut non daté",
};

/** Quick filters an agent actually uses: who is this person today. */
type Filter = "verified" | "all" | "player" | "coach" | "official" | "ex_player" | "agents" | "news" | "verify" | "none" | "team" | "pending";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Tous" },
  { key: "verified", label: "✓ Identité vérifiée" },
  { key: "player", label: "⚽ Joueurs" },
  { key: "coach", label: "📋 Entraîneurs" },
  { key: "official", label: "💼 Dirigeants" },
  { key: "ex_player", label: "🎖️ Anciens joueurs" },
  { key: "agents", label: "🤝 Agents" },
  { key: "news", label: "📰 Dans l'actu" },
  { key: "verify", label: "À vérifier" },
  { key: "none", label: "Sans fiche TM" },
  { key: "team", label: "🔒 Équipe" },
  { key: "pending", label: "Non classés" },
];
const PAGE = 40;

export type TableRow = {
  id: string;
  name: string;
  role?: ContactRole | null;
  label?: string | null;
  phones?: string[];
  emails?: string[];
  result?: ContactResult | null;
  enrichment?: import("@/lib/types").Enrichment | null;
  representation?: import("@/lib/types").Representation | null;
  verified?: { ok: boolean; qid: string | null; by: string | null; at: string } | null;
  masked?: { phones: string[]; emails: string[] } | null;
  news?: import("@/lib/news").NewsItem[] | null;
  org?: import("@/lib/clubs").Org | null;
  /** "locked" = behind the paywall, "pending" = not classified yet, "error" = last run failed */
  state: "open" | "locked" | "pending" | "error";
  actions?: React.ReactNode;
  onPick?: (c: NonNullable<ContactResult["candidates"]>[number]) => void;
  /** Restricted to team members (shown to admin and team members only). */
  team?: boolean;
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const hasTm = (r: TableRow) => r.state === "open" && (r.result?.category === "tm_profile" || r.result?.category === "to_verify");
const needsCheck = (r: TableRow) => r.state === "open" && (r.result?.category === "to_verify" || r.result?.category === "ambiguous");

type Adv = { pos: "" | "GK" | "DF" | "MF" | "FW"; ageMin: number | null; ageMax: number | null; nat: string; ctry: string; league: string; status: "" | "free" | "injured" | "active" };
const ADV0: Adv = { pos: "", ageMin: null, ageMax: null, nat: "", ctry: "", league: "", status: "" };

/** Country as shown on the card ("🇲🇦 Maroc"), also the key of the country filter. */
const countryKey = (x: ContactResult | null | undefined) => { const c = contactCountry(x); return c ? `${c.flag} ${c.name}` : x?.nationality ?? null; };

/** Advanced search: only contacts whose data answers the question (unknown = excluded while the filter is on). */
function matchesAdv(r: TableRow, a: Adv): boolean {
  const x = r.state === "open" ? r.result : null;
  if (!x) return false;
  if (a.pos && x.positionGroup !== a.pos) return false;
  if (a.ageMin !== null && (x.age ?? -1) < a.ageMin) return false;
  if (a.ageMax !== null && (x.age ?? 999) > a.ageMax) return false;
  if (a.nat && countryKey(x) !== a.nat) return false;
  if (a.ctry && x.clubCountry !== a.ctry) return false;
  if (a.league && x.league !== a.league) return false;
  const st = x.statusText ?? "";
  if (a.status === "free" && !/^Libre/.test(st)) return false;
  if (a.status === "injured" && !/bless/i.test(st)) return false;
  if (a.status === "active" && !(x.profile === "player" && x.currentClub)) return false;
  return true;
}

/** One small pictogram per kind of contact, so a list can be scanned at a glance. */
const KIND_ICON: Record<string, { i: string; t: string }> = {
  player: { i: "⚽", t: "Joueur" }, ex_player: { i: "🎖️", t: "Ancien joueur" }, coach: { i: "📋", t: "Entraîneur" },
  director: { i: "💼", t: "Dirigeant" }, agent: { i: "🤝", t: "Agent" }, scout: { i: "🔭", t: "Recruteur / scout" },
  staff: { i: "🧰", t: "Staff" }, club: { i: "🏟️", t: "Club" },
};
function kindOf(r: TableRow): string | null {
  const p = r.state === "open" && (r.result?.category === "tm_profile" || r.result?.category === "to_verify") ? r.result?.profile : null;
  if (p === "player" || p === "ex_player" || p === "coach") return p;
  if (p === "official") return r.role === "agent" ? "agent" : "director";
  if (r.role === "player" && p !== "deceased") return "player";
  return r.role && KIND_ICON[r.role] ? r.role : null;
}
function KindBadge({ r }: { r: TableRow }) {
  const k = kindOf(r);
  if (!k) return null;
  const { i, t } = KIND_ICON[k];
  return <span className={`kbadge k-${k}`} title={t} aria-label={t}>{i}</span>;
}

function matches(r: TableRow, f: Filter): boolean {
  switch (f) {
    case "all": return true;
    case "agents": return r.role === "agent";
    case "news": return Boolean(r.news?.length);
    case "verify": return needsCheck(r);
    case "team": return Boolean(r.team);
    case "verified": return r.state === "open" && verifyLevel(r.result, r.verified) !== "none";
    case "pending": return r.state === "pending" || r.state === "error";
    case "none": return r.state === "open" && (r.result?.category === "not_found" || r.result?.category === "player_no_tm");
    default: return hasTm(r) && r.result?.profile === f;
  }
}

/** Order: people with a profile first (active before former), then to-check, then the rest, locked last. */
function rank(r: TableRow): number {
  if (r.state === "locked") return 90;
  if (r.state !== "open" || !r.result) return 100;
  const order: Partial<Record<Category, number>> = { tm_profile: 0, to_verify: 1, ambiguous: 2, player_no_tm: 3, not_found: 4 };
  const prof: Record<Profile, number> = { player: 0, coach: 1, official: 2, ex_player: 3, unknown: 4, deceased: 5 };
  return (order[r.result.category] ?? 5) * 10 + (r.result.profile ? prof[r.result.profile] : 6);
}

function initials(name: string) {
  const t = name.replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/);
  return ((t[0]?.[0] ?? "") + (t.length > 1 ? t[t.length - 1][0] : "")).toUpperCase() || "·";
}

/** Search + quick filters + paged list of contact cards. Used by the agent portal and the back office. */
export type TrackFn = (kind: "call" | "whatsapp" | "email" | "transfermarkt" | "search" | "filter", contactId: string | null, detail?: string) => void;
export type RevealFn = (contactId: string) => Promise<void>;
export type VerifyFn = (contactId: string, ok: boolean) => Promise<void>;
export type ReportFn = (contactId: string, phone: string) => Promise<void>;
export type SuggestFn = (contactId: string, items: Array<{ kind: "name" | "club" | "note" | "agent"; value: string }>) => Promise<void>;

/** "Proposer une correction": one small form (current club or "sans club", name, message) instead of chained pop-ups. */
function SuggestLink({ r, onSuggest }: { r: TableRow; onSuggest: SuggestFn }) {
  const x = r.state === "open" ? r.result : null;
  const isPlayer = ["player", "ex_player", "unknown"].includes(x?.profile ?? "unknown") && !["agent", "director", "scout", "staff", "coach"].includes(r.role ?? "");
  const shownClub = x?.currentClub ?? "";
  const [state, setState] = useState<"idle" | "open" | "busy" | "done" | "err">("idle");
  const [club, setClub] = useState(shownClub);
  const [free, setFree] = useState(false);
  const [name, setName] = useState(r.name);
  const [note, setNote] = useState("");
  if (state === "done") return <span className="report done">Merci, correction envoyée ✓</span>;
  if (state === "idle") return <button className="report" onClick={() => setState("open")}>Proposer une correction</button>;
  const send = async () => {
    const items: Array<{ kind: "name" | "club" | "note"; value: string }> = [];
    if (free) items.push({ kind: "club", value: "libre" });
    else if (club.trim() && club.trim() !== shownClub) items.push({ kind: "club", value: club.trim() });
    if (name.trim() && name.trim() !== r.name) items.push({ kind: "name", value: name.trim() });
    if (note.trim()) items.push({ kind: "note", value: note.trim() });
    if (!items.length) { setState("idle"); return; }
    setState("busy");
    try { await onSuggest(r.id, items); setState("done"); } catch { setState("err"); }
  };
  return (
    <form className="suggest-form" onSubmit={(e) => { e.preventDefault(); void send(); }} style={{ display: "grid", gap: 6, marginTop: 6 }}>
      <label className="sub">{isPlayer ? "Club actuel" : "Club / fonction actuelle"}
        <input className="field" value={free ? "" : club} disabled={free} placeholder={isPlayer ? "ex. Olympique de Marseille" : "ex. Directeur sportif, Raja"} onChange={(e) => setClub(e.target.value)} />
      </label>
      {isPlayer && <label className="sub"><input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> Sans club (libre)</label>}
      <label className="sub">Nom
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="sub">Message pour l&apos;équipe (optionnel)
        <textarea className="field" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. prêté jusqu'en juin, source…" />
      </label>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" type="submit" disabled={state === "busy"}>{state === "busy" ? "Envoi…" : "Envoyer"}</button>
        <button className="btn ghost" type="button" onClick={() => setState("idle")}>Annuler</button>
        {state === "err" && <span className="err">Échec, réessayez.</span>}
      </div>
    </form>
  );
}

type BrowserProps = { rows: TableRow[]; admin?: boolean; onReport?: ReportFn; onSuggest?: SuggestFn; onTrack?: TrackFn; onVerify?: VerifyFn; onReveal?: RevealFn; bulk?: (ids: string[], clear: () => void) => React.ReactNode };

/** Two ways in: the contact list, or clubs ("who do we know at club X?"). */
export function ContactBrowser(p: BrowserProps) {
  const [tab, setTab] = useState<"contacts" | "clubs">("contacts");
  return (
    <>
      <div className="viewtabs" role="tablist" aria-label="Vue">
        <button role="tab" aria-selected={tab === "contacts"} onClick={() => setTab("contacts")}>👥 Contacts</button>
        <button role="tab" aria-selected={tab === "clubs"} onClick={() => setTab("clubs")}>🏟️ Clubs</button>
      </div>
      {tab === "contacts" ? <ContactList {...p} /> : <ClubsView {...p} />}
    </>
  );
}

const ORDER: Record<string, number> = { director: 0, coach: 1, scout: 2, staff: 3, club: 4, player: 5, agent: 6 };
const GROUP_FR: Record<string, string> = { director: "Direction", coach: "Staff technique", scout: "Recrutement", staff: "Staff", club: "Club", player: "Joueurs", agent: "Agents", other: "Autres" };

/** Clubs where the book has at least one person, with everyone we know there. */
function ClubsView({ rows, admin = false, onReport, onSuggest, onTrack, onVerify, onReveal }: BrowserProps) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [n, setN] = useState(60);
  const [sort, setSort] = useState<"staff" | "all" | "name">("staff");
  const clubs = useMemo(() => {
    const m = new Map<string, { key: string; club: string; rows: TableRow[]; country: Map<string, number>; league: Map<string, number> }>();
    for (const r of rows) {
      if (!r.org || r.state === "locked") continue;
      const c = m.get(r.org.key) ?? { key: r.org.key, club: r.org.club, rows: [] as TableRow[], country: new Map<string, number>(), league: new Map<string, number>() };
      c.rows.push(r);
      const add = (mm: Map<string, number>, v?: string | null) => { if (v) mm.set(v, (mm.get(v) ?? 0) + 1); };
      add(c.country, r.result?.clubCountry); add(c.league, r.result?.league);
      m.set(r.org.key, c);
    }
    const top = (mm: Map<string, number>) => [...mm.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return [...m.values()].map((c) => {
      const kinds = new Map<string, number>();
      for (const r of c.rows) { const k = kindOf(r) ?? "other"; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
      const staff = c.rows.length - (kinds.get("player") ?? 0) - (kinds.get("agent") ?? 0);
      return { ...c, kinds, staff, country: top(c.country), league: top(c.league) };
    });
  }, [rows]);
  const f = fold(q.trim());
  const list = clubs
    .filter((c) => !f || fold([c.club, c.country ?? "", c.league ?? "", ...c.rows.map((r) => r.name)].join(" ")).includes(f))
    .sort((a, b) => sort === "name" ? a.club.localeCompare(b.club, "fr") : sort === "all" ? b.rows.length - a.rows.length || a.club.localeCompare(b.club, "fr") : b.staff - a.staff || b.rows.length - a.rows.length || a.club.localeCompare(b.club, "fr"));
  return (
    <div className="browser">
      <div className="searchbar">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        <input type="search" placeholder="Club, pays, championnat ou nom…" value={q} onChange={(e) => { setQ(e.target.value); setN(60); }} aria-label="Chercher un club" />
      </div>
      <div className="row" style={{ margin: "-4px 0 10px" }}>
        <span className="result-count" style={{ margin: 0 }}>{list.length} club{list.length > 1 ? "s" : ""}</span>
        <span className="spacer" />
        <label className="sub">Trier <select className="field" style={{ width: "auto", display: "inline-block" }} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="staff">Dirigeants et staff d&apos;abord</option><option value="all">Nombre de contacts</option><option value="name">Nom</option>
        </select></label>
      </div>
      {list.length === 0 ? <p className="empty">Aucun club ne correspond.</p> : (
        <ul className="clubs">
          {list.slice(0, n).map((c) => {
            const isOpen = open === c.key || list.length === 1;
            const groups = [...new Set(c.rows.map((r) => kindOf(r) ?? "other"))].sort((a, b) => (ORDER[a] ?? 9) - (ORDER[b] ?? 9));
            return (
              <li key={c.key} className={`club${isOpen ? " open" : ""}`}>
                <button className="club-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.key)}>
                  <span className="club-name">{c.club}</span>
                  <span className="sub">{[c.country, c.league].filter(Boolean).join(" · ")}</span>
                  <span className="club-kinds">
                    {groups.map((k) => <span key={k} className="kchip" title={GROUP_FR[k] ?? k}>{KIND_ICON[k]?.i ?? "👤"} {c.kinds.get(k)}</span>)}
                  </span>
                </button>
                {isOpen && groups.map((k) => (
                  <div key={k} className="club-group">
                    <h4>{GROUP_FR[k] ?? k}</h4>
                    <ul className="cards">
                      {c.rows.filter((r) => (kindOf(r) ?? "other") === k).sort((a, b) => a.name.localeCompare(b.name, "fr")).map((r) => (
                        <ContactCard key={r.id} r={r} admin={admin} onReport={onReport} onSuggest={onSuggest} onTrack={onTrack} onVerify={onVerify} onReveal={onReveal} />
                      ))}
                    </ul>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > n && <button className="btn ghost more" onClick={() => setN(n + 120)}>Afficher plus · {list.length - n} clubs</button>}
    </div>
  );
}

function ContactList({ rows, admin = false, onReport, onSuggest, onTrack, onVerify, onReveal, bulk }: BrowserProps) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [adv, setAdv] = useState<Adv>(ADV0);
  const [showAdv, setShowAdv] = useState(false);
  const facets = useMemo(() => {
    const count = (f: (r: TableRow) => string | null | undefined) => {
      const m = new Map<string, number>();
      for (const r of rows) { const v = r.state === "open" ? f(r) : null; if (v) m.set(v, (m.get(v) ?? 0) + 1); }
      return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    };
    return { nat: count((r) => countryKey(r.result)), ctry: count((r) => r.result?.clubCountry), league: count((r) => r.result?.league) };
  }, [rows]);
  const advOn = JSON.stringify(adv) !== JSON.stringify(ADV0);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter((r) => matches(r, f.key)).length])) as Record<Filter, number>, [rows]);
  const filtered = useMemo(() => {
    const f = fold(q.trim());
    return rows
      .filter((r) => matches(r, filter))
      .filter((r) => !advOn || matchesAdv(r, adv))
      .filter((r) => !f || fold([r.name, r.label ?? "", ...(r.phones ?? []), ...(r.emails ?? []), r.result?.matchedName ?? "", r.result?.currentClub ?? "", r.result?.statusText ?? "", r.org?.club ?? "", r.org?.fn ?? ""].join(" ")).includes(f))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "fr"));
  }, [rows, filter, q, adv, advOn]);
  const shown = filtered.slice(0, limit);
  // Usage tracking (users only): what is searched / filtered, once the user pauses typing.
  const nFound = filtered.length;
  useEffect(() => {
    const term = q.trim();
    if (admin || !onTrack || term.length < 2) return;
    const t = setTimeout(() => onTrack("search", null, `${term} → ${nFound}`), 1500);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (admin || !onTrack || (filter === "all" && !advOn)) return;
    const parts = [filter !== "all" ? FILTERS.find((f) => f.key === filter)?.label : null, adv.pos && `poste ${adv.pos}`, (adv.ageMin || adv.ageMax) && `âge ${adv.ageMin ?? ""}-${adv.ageMax ?? ""}`, adv.nat && adv.nat, adv.ctry && `pays club ${adv.ctry}`, adv.league && adv.league, adv.status && `statut ${adv.status}`].filter(Boolean);
    const t = setTimeout(() => onTrack("filter", null, `${parts.join(", ")} → ${nFound}`), 1500);
    return () => clearTimeout(t);
  }, [filter, adv]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="browser">
      <div className="searchbar">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        <input type="search" placeholder="Nom, club, numéro…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} aria-label="Chercher" />
      </div>
      <div className="row" style={{ margin: "-4px 0 10px" }}>
        <button className="link-btn" onClick={() => setShowAdv(!showAdv)}>{showAdv ? "Masquer" : "Recherche avancée"}{advOn ? " · filtres actifs" : ""}</button>
        {advOn && <button className="link-btn danger" onClick={() => setAdv(ADV0)}>Réinitialiser</button>}
      </div>
      {showAdv && (
        <div className="advpanel">
          <label>Poste
            <select className="field" value={adv.pos} onChange={(e) => setAdv({ ...adv, pos: e.target.value as Adv["pos"] })}>
              <option value="">Tous</option><option value="GK">Gardien</option><option value="DF">Défenseur</option><option value="MF">Milieu</option><option value="FW">Attaquant</option>
            </select>
          </label>
          <label>Âge
            <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
              <input className="field" type="number" min={14} max={60} placeholder="min" value={adv.ageMin ?? ""} onChange={(e) => setAdv({ ...adv, ageMin: e.target.value ? Number(e.target.value) : null })} />
              <input className="field" type="number" min={14} max={60} placeholder="max" value={adv.ageMax ?? ""} onChange={(e) => setAdv({ ...adv, ageMax: e.target.value ? Number(e.target.value) : null })} />
            </span>
          </label>
          <label>Pays (sélection)
            <select className="field" value={adv.nat} onChange={(e) => setAdv({ ...adv, nat: e.target.value })}>
              <option value="">Toutes</option>{facets.nat.map(([v, n]) => <option key={v} value={v}>{v} ({n})</option>)}
            </select>
          </label>
          <label>Pays du club
            <select className="field" value={adv.ctry} onChange={(e) => setAdv({ ...adv, ctry: e.target.value })}>
              <option value="">Tous</option>{facets.ctry.map(([v, n]) => <option key={v} value={v}>{v} ({n})</option>)}
            </select>
          </label>
          <label>Championnat
            <select className="field" value={adv.league} onChange={(e) => setAdv({ ...adv, league: e.target.value })}>
              <option value="">Tous</option>{facets.league.map(([v, n]) => <option key={v} value={v}>{v} ({n})</option>)}
            </select>
          </label>
          <label>Statut
            <select className="field" value={adv.status} onChange={(e) => setAdv({ ...adv, status: e.target.value as Adv["status"] })}>
              <option value="">Tous</option><option value="free">Libres (sans club)</option><option value="injured">Blessés</option><option value="active">En club</option>
            </select>
          </label>
        </div>
      )}
      <div className="chips" role="toolbar" aria-label="Filtres">
        {FILTERS.filter((f) => (f.key === "all" || counts[f.key] > 0) && (admin || (f.key !== "verified" && f.key !== "team" && f.key !== "pending"))).map((f) => (
          <button key={f.key} className="chip" aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setLimit(PAGE); }}>
            {f.label}<span className="chip-n">{counts[f.key]}</span>
          </button>
        ))}
      </div>
      {bulk ? (
        <div className="row bulkbar">
          <label className="sub"><input type="checkbox" checked={filtered.length > 0 && filtered.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(filtered.map((r) => r.id)) : new Set())} /> {filtered.length} contact{filtered.length > 1 ? "s" : ""} · tout sélectionner</label>
          <span className="spacer" />
          {sel.size > 0 && <span className="sub">{sel.size} sélectionné(s)</span>}
          {bulk([...sel], () => setSel(new Set()))}
        </div>
      ) : <p className="result-count">{filtered.length} contact{filtered.length > 1 ? "s" : ""}</p>}
      {shown.length ? <ul className="cards">{shown.map((r) => (
        <ContactCard key={r.id} r={r} admin={admin} onReport={onReport} onSuggest={onSuggest} onTrack={onTrack} onVerify={onVerify} onReveal={onReveal}
          selected={bulk ? sel.has(r.id) : undefined}
          onSelect={bulk ? () => setSel((x) => { const n = new Set(x); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; }) : undefined} />
      ))}</ul> : <p className="empty">Aucun contact ne correspond.</p>}
      {filtered.length > limit && <button className="btn ghost more" onClick={() => setLimit(limit + PAGE * 2)}>Afficher plus · {filtered.length - limit} restants</button>}
    </div>
  );
}

function ReportLink({ onReport, id, phone }: { onReport: ReportFn; id: string; phone: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "err">("idle");
  if (state === "done") return <span className="report done">Signalé ✓</span>;
  return (
    <button className="report" disabled={state === "busy"} title="Ce numéro ne fonctionne pas : signaler pour vérification"
      onClick={async () => {
        if (!confirm(`Signaler le ${phone} comme erroné ?`)) return;
        setState("busy");
        try { await onReport(id, phone); setState("done"); } catch { setState("err"); }
      }}>
      {state === "err" ? "Réessayer" : "Numéro erroné ?"}
    </button>
  );
}

function Masked({ r, onReveal }: { r: TableRow; onReveal: RevealFn }) {
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  const m = r.masked!;
  return (
    <div className="reach">
      {[...m.phones, ...m.emails].map((x, i) => <span key={i} className="reach-link masked">{x}</span>)}
      <button className="wa reveal" disabled={state === "busy"} onClick={async () => { setState("busy"); try { await onReveal(r.id); setState("idle"); } catch (e) { setState(e instanceof Error ? e.message : "Indisponible"); } }}>
        {state === "busy" ? "…" : "Afficher le numéro"}
      </button>
      {state !== "idle" && state !== "busy" && <span className="warn" style={{ margin: 0 }}>{state}</span>}
    </div>
  );
}

function Reach({ r, onReport, onTrack, onReveal }: { r: TableRow; onReport?: ReportFn; onTrack?: TrackFn; onReveal?: RevealFn }) {
  if (!r.phones?.length && !r.emails?.length && r.masked && (r.masked.phones.length || r.masked.emails.length) && onReveal) return <Masked r={r} onReveal={onReveal} />;
  if (!r.phones?.length && !r.emails?.length) return null;
  return (
    <div className="reach">
      {r.phones?.map((p) => (
        <span key={p} className="reach-item">
          <a className="reach-link" href={`tel:${p}`} onClick={() => onTrack?.("call", r.id, p)}>{p}</a>
          {p.startsWith("+") && <a className="wa" href={`https://wa.me/${p.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${p}`} onClick={() => onTrack?.("whatsapp", r.id, p)}>WhatsApp</a>}
          {onReport && <ReportLink onReport={onReport} id={r.id} phone={p} />}
        </span>
      ))}
      {r.emails?.map((e) => <a key={e} className="reach-link" href={`mailto:${e}`} onClick={() => onTrack?.("email", r.id, e)}>{e}</a>)}
    </div>
  );
}

const ROLE_FR: Record<string, string> = { player: "Joueur", coach: "Entraîneur", director: "Directeur sportif", scout: "Scout", agent: "Agent", staff: "Staff", other: "" };

/** Web-search (AI) check: current role/club as found online, dated, with its own Transfermarkt link if any. */
function WebCheck({ r, hasTm }: { r: TableRow; hasTm: boolean }) {
  const e = r.enrichment;
  if (!e || e.confidence !== "high" || (!e.currentClub && !e.transfermarktUrl)) return null;
  const role = e.role ? ROLE_FR[e.role] ?? "" : "";
  const who = e.matchedName && fold(e.matchedName) !== fold(r.name) ? `${e.matchedName} · ` : "";
  return (
    <div className="webcheck">
      <span className="tag">Web</span>
      <span>{who}{[role, e.currentClub].filter(Boolean).join(" – ")}</span>
      <span className="muted-text"> · {new Date(e.checkedAt).toLocaleDateString("fr-FR")}</span>
    </div>
  );
}

/** Who represents the player, with the agency's public business contact. */
function RepLine({ r, onSuggest }: { r: TableRow; onSuggest?: SuggestFn }) {
  const rep = r.representation;
  const [sent, setSent] = useState(false);
  const ask = onSuggest && r.result?.profile === "player" ? (
    sent ? <span className="report done">Envoyé ✓</span> : (
      <button className="report" onClick={async () => {
        const v = prompt("Représentant actuel (agent / agence, contact pro) :", rep ? [rep.agent, rep.agency].filter(Boolean).join(" · ") : "");
        if (v === null || !v.trim()) return;
        try { await onSuggest(r.id, [{ kind: "agent", value: v.trim() }]); setSent(true); } catch { /* ignore */ }
      }}>{rep ? "Changement ?" : "Indiquer le représentant"}</button>
    )
  ) : null;
  if (!rep || !(rep.agent || rep.agency)) return ask ? <div className="rep muted-text">{ask}</div> : null;
  return (
    <div className="rep">
      <span className="tag">Représenté par</span>
      <span>{[rep.agent, rep.agency].filter(Boolean).join(" · ")}{rep.fifaLicensed ? " · licence FIFA" : ""}</span>
      {rep.website && <a href={rep.website} target="_blank" rel="noopener noreferrer">site ↗</a>}
      {rep.officePhone && <a className="reach-link" href={`tel:${rep.officePhone.replace(/[^\d+]/g, "")}`}>{rep.officePhone}</a>}
      {rep.businessEmail && <a href={`mailto:${rep.businessEmail}`}>{rep.businessEmail}</a>}
      <span className="muted-text">· {rep.asOf ? `source ${rep.asOf}` : new Date(rep.checkedAt).toLocaleDateString("fr-FR")}</span>
      {ask}
    </div>
  );
}

const LEVEL_TITLE = { team: "Identité confirmée par l'équipe : c'est bien cette personne (ne dit rien du club actuel)", auto: "Identité : club, nationalité ou date de naissance concordants (ne dit rien du club actuel)" };

const SRC: Record<string, string> = { team: "correction de l'équipe", "api-football": "API-Football", web: "Transfermarkt", wikidata: "Wikidata" };

/** Status freshness: when and from where the club was last checked. Older than 45 days = to refresh. */
function Fresh({ x }: { x: ContactResult }) {
  const at = x.statusCheckedAt ? new Date(x.statusCheckedAt) : null;
  if (!at) return null;
  const days = Math.floor((Date.now() - at.getTime()) / 86400_000);
  const src = x.sources?.includes("team") ? "team" : x.sources?.includes("api-football") ? "api-football" : x.sources?.includes("web") ? "web" : "wikidata";
  return <span className={`fresh${days > 45 ? " old" : ""}`} title={`Statut vérifié le ${at.toLocaleDateString("fr-FR")} (${SRC[src]})`}> · {days > 45 ? "à rafraîchir" : days === 0 ? "vérifié aujourd'hui" : `vérifié il y a ${days} j`} ({SRC[src]})</span>;
}

function VerifyBar({ r, onVerify, admin }: { r: TableRow; onVerify?: VerifyFn; admin: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const level = verifyLevel(r.result, r.verified);
  if (!r.result?.wikidataId) return null;
  if (level === "team") return <div className="vbar"><span className="vbadge ok" title={`${LEVEL_TITLE.team}${r.verified?.by ? ` (${r.verified.by}, ${new Date(r.verified.at).toLocaleDateString("fr-FR")})` : ""}`}>✓ Identité confirmée</span></div>;
  return (
    <div className="vbar">
      {level === "auto" ? <span className="vbadge ok" title={LEVEL_TITLE.auto}>✓ Identité vérifiée</span> : admin ? <span className="vbadge q" title="Correspondance sur le nom seulement">? Identité à confirmer</span> : null}
      {onVerify && (state === "sent" ? <span className="report done">Merci ✓</span> : (
        <>
          <button className="vbtn" disabled={state === "busy"} onClick={async () => { setState("busy"); try { await onVerify(r.id, true); setState("sent"); } catch { setState("idle"); } }}>C'est bien lui</button>
          <button className="vbtn no" disabled={state === "busy"} onClick={async () => { if (!confirm(`Ce profil n'est pas ${r.name} ?`)) return; setState("busy"); try { await onVerify(r.id, false); setState("sent"); } catch { setState("idle"); } }}>Pas lui</button>
        </>
      ))}
    </div>
  );
}

function ContactCard({ r, admin, onReport, onSuggest, onTrack, onVerify, onReveal, selected, onSelect }: { r: TableRow; admin: boolean; onReport?: ReportFn; onSuggest?: SuggestFn; onTrack?: TrackFn; onVerify?: VerifyFn; onReveal?: RevealFn; selected?: boolean; onSelect?: () => void }) {
  const pick = onSelect ? <input className="csel" type="checkbox" checked={Boolean(selected)} onChange={onSelect} aria-label={`Sélectionner ${r.name}`} /> : null;
  const x = r.state === "open" ? r.result : null;
  const roleLabel = r.role && r.role !== "unknown" ? ROLE_LABEL[r.role] : null;

  if (!x) {
    return (
      <li className={`ccard${r.state === "locked" ? " is-locked" : ""}${selected ? " is-sel" : ""}`}>
        {pick}
        <div className="av-wrap"><div className="avatar p-none">{r.state === "locked" ? "🔒" : initials(r.name)}</div><KindBadge r={r} /></div>
        <div className="cbody">
          <div className="cname">{r.name}</div>
          {roleLabel && <div className="cmeta">{roleLabel}</div>}
          <div className="cstatus muted-text">{r.state === "locked" ? "Débloquez avec un code d'accès" : r.state === "error" ? "Source indisponible, relancer" : "Vérification en cours"}</div>
        </div>
        {admin && r.actions && <div className="cactions">{r.actions}</div>}
      </li>
    );
  }

  // Country: national team, else nationality, else the phone number's country code.
  const country = contactCountry(x, r.phones);
  const countryText = country ? `${country.flag} ${country.name}` : x.nationality ?? null;
  const meta = [roleLabel, x.age ? `${x.age} ans` : null, x.position].filter(Boolean).join(" · ");
  const identified = x.matchedName && fold(x.matchedName) !== fold(r.name) ? x.matchedName : null;
  const profile = x.category === "tm_profile" || x.category === "to_verify" ? x.profile ?? "unknown" : null;

  return (
    <li className={`ccard${selected ? " is-sel" : ""}`}>
      {pick}
      <div className="av-wrap">
        <div className={`avatar p-${profile ?? "none"}`}>
          {initials(identified ?? r.name)}
          {x.photo && <img src={x.photo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
        </div>
        <KindBadge r={r} />
      </div>
      <div className="cbody">
        <div className="ctop">
          <div className="cid">
            <div className="cname">{r.name}{r.team && <span className="teambadge" title="Visible par l'équipe uniquement">🔒 équipe</span>}</div>
            {identified && <div className="cmeta">= {identified}</div>}
            {(meta || countryText) && (
              <div className="cmeta">
                {meta}{meta && countryText ? " · " : ""}
                {countryText && <span className="ccountry" title={country?.why ?? "Nationalité"}>{countryText}</span>}
              </div>
            )}
          </div>
          {x.transfermarktUrl
            ? <a className="tm-btn" href={x.transfermarktUrl} target="_blank" rel="noopener noreferrer" onClick={() => onTrack?.("transfermarkt", r.id)}>Transfermarkt <span aria-hidden="true">↗</span></a>
            : x.altProfile && x.category === "tm_profile" && /^(Élevée|Bonne)/.test(x.confidenceLabel ?? "") && <a className="tm-btn alt" href={x.altProfile.url} target="_blank" rel="noopener noreferrer" title="Pas de fiche Transfermarkt : meilleure fiche disponible" onClick={() => onTrack?.("transfermarkt", r.id, x.altProfile!.source)}>{x.altProfile.source} <span aria-hidden="true">↗</span></a>}
        </div>

        {profile && (
          <div className="cstatus">
            <span className={`dot p-${profile}`} aria-hidden="true" />
            <span>{x.statusText ?? PROFILE_LABEL[profile]}{x.since ? <span className="since"> · depuis {x.since}</span> : null}{profile === "player" && !x.sources?.some((s) => s === "api-football" || s === "team") && <span className="since" title="Club non confirmé par API-Football : ouvrez la fiche Transfermarkt pour vérifier"> · à confirmer</span>}{x.sources?.includes("team") && <span className="since" title={x.note ?? "Corrigé par l'équipe"}> · corrigé par l&apos;équipe</span>}{admin && <Fresh x={x} />}</span>
          </div>
        )}
        {!profile && x.category === "not_found" && (
          <div className="cstatus muted-text">Pas de fiche identifiée</div>
        )}
        {admin && (x.category === "tm_profile" || x.category === "to_verify") && <VerifyBar r={r} onVerify={onVerify} admin={admin} />}
        {x.category === "to_verify" && <div className="warn">À vérifier : correspondance incertaine{x.confidenceLabel?.includes("rôle") ? " (le rôle du carnet ne correspond pas)" : ""}</div>}

        {x.category === "ambiguous" && x.candidates?.length ? (
          <div className="cands">
            <div className="warn">Plusieurs personnes portent ce nom</div>
            <ul>
              {x.candidates.map((c, i) => (
                <li key={i}>
                  {c.transfermarktUrl ? <a href={c.transfermarktUrl} target="_blank" rel="noopener noreferrer">{c.name}</a> : c.name}
                  <span className="muted-text">{c.birthDate ? ` · ${c.birthDate.slice(0, 4)}` : ""}{c.club ? ` · ${c.club}` : ""}</span>
                  {r.onPick && <> <button className="link-btn" onClick={() => r.onPick!(c)}>C'est lui</button></>}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {r.label && fold(r.label) !== fold(r.name) && <div className="clabel">{r.label}</div>}
        {r.org && r.org.via !== "tm" && <div className="corg">🏟️ {[r.org.fn, r.org.club, r.org.country].filter(Boolean).join(" · ")}</div>}
        <WebCheck r={r} hasTm={Boolean(x.transfermarktUrl)} />
        <RepLine r={r} onSuggest={onSuggest} />
        {r.news?.length ? (
          <ul className="news">
            {r.news.slice(0, 2).map((n) => (
              <li key={n.url}><span aria-hidden="true">📰</span> <a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a> <span className="sub">{[n.source, new Date(n.at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })].filter(Boolean).join(" · ")}</span></li>
            ))}
          </ul>
        ) : null}
        <Reach r={r} onReport={onReport} onTrack={onTrack} onReveal={onReveal} />
        {onSuggest && <div className="suggest"><SuggestLink r={r} onSuggest={onSuggest} /></div>}
        {x.transfermarktUrl2 && <a className="alt-link" href={x.transfermarktUrl2} target="_blank" rel="noopener noreferrer">Autre fiche Transfermarkt (joueur / entraîneur)</a>}
        {admin && <div className="cfoot">{x.confidenceLabel && <span>{x.confidenceLabel}</span>}<span>Vérifié le {new Date(x.statusCheckedAt).toLocaleDateString("fr-FR")}</span></div>}
      </div>
      {admin && r.actions && <div className="cactions">{r.actions}</div>}
    </li>
  );
}
