/**
 * Club index for the "who do we know at club X?" view.
 * A contact's club comes from (best first): a Transfermarkt-backed / identified current club, the book's club
 * field, or a known club name written in the book label ("Abdurrahman Dereli Sivasspor sportif direktör").
 */

export type Org = { club: string; key: string; via: "tm" | "ai" | "book" | "label"; fn?: string | null; country?: string | null };

type In = { id: string; name: string; label: string | null; club: string | null; orgAi?: { club: string | null; country: string | null; fn: string | null } | null; result: { category?: string; profile?: string | null; currentClub?: string | null; note?: string | null } | null };

const GENERIC = new Set([
  "fc", "cf", "sc", "ac", "as", "cd", "ud", "sd", "ss", "us", "ca", "afc", "cfc", "fk", "sk", "nk", "bk", "if", "sv", "vfb", "vfl", "tsv", "rc", "rcd", "sl", "sa", "kv", "krc", "rsc",
  "club", "clube", "klub", "kulubu", "football", "futbol", "futebol", "fussball", "calcio", "foot", "soccer", "sport", "sports", "spor", "esporte",
  "de", "del", "da", "do", "di", "la", "le", "les", "los", "the", "of", "and", "y", "e", "al", "el", "real", "city", "united", "athletic", "atletico", "sporting", "olympique", "racing", "union", "fc.",
]);
const COUNTRIES: Set<string> = (() => {
  const s = new Set<string>();
  try {
    const dns = ["en", "fr", "de", "es", "it", "pt", "nl", "tr", "ar"].map((l) => new Intl.DisplayNames([l], { type: "region" }));
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      for (const d of dns) { const n = d.of(code); if (n && n !== code) s.add(fold(n)); }
    }
  } catch { /* no Intl data: skip */ }
  for (const x of ["uae", "emirates", "saudi", "saudi arabia", "arabie saoudite", "usa", "uk", "england", "angleterre", "scotland", "ksa", "qatar", "katar", "maroc", "morocco", "holland", "hollande", "saudi arabien", "bosnien", "afrika", "afrique", "africa", "europe", "europa", "asia", "asien", "golf", "gulf", "emirate", "vae", "katar qatar", "qatar katar", "kosova", "england uk"]) s.add(x);
  return s;
})();

export function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
/** Words that are not a club on their own (functions, competitions, generic structures). */
const JUNK = new Set(["academy", "akademie", "academie", "academia", "nationalteam", "national", "team", "nationalmannschaft", "selection", "regionalliga", "liga", "league", "ligue", "bundesliga", "oberliga", "verband", "federation", "federacion", "fifa", "uefa", "caf", "afc", "agentur", "agency", "agent", "agents", "scout", "scouting", "berater", "spielerberater", "manager", "management", "president", "director", "sportdirector", "coach", "trainer", "staff", "youth", "jugend", "u17", "u19", "u21", "u23", "women", "frauen", "ladies", "global", "international", "group", "consulting", "sports", "pro", "players", "player", "intermediary"]);
const toks = (s: string) => fold(s).split(" ").filter((t) => t && !/^\d+$/.test(t));
const distinct = (s: string) => toks(s).filter((t) => !GENERIC.has(t));

export function clubKey(name: string): string | null {
  const d = distinct(name);
  if (!d.length || !d.some((t) => t.length >= 4) || d.every((t) => JUNK.has(t) || COUNTRIES.has(t))) return null;
  const key = [...new Set(d)].sort().join(" ");
  return COUNTRIES.has(key) || COUNTRIES.has(d.join(" ")) ? null : key;
}
const isCountry = (s: string) => COUNTRIES.has(fold(s));

/** Clubs for every contact that can be placed at one (id → Org). */
export function assignClubs(rows: In[]): Map<string, Org> {
  const out = new Map<string, Org>();
  const display = new Map<string, Map<string, number>>(); // key → display name counts
  const note = (key: string, name: string) => {
    const m = display.get(key) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + 1);
    display.set(key, m);
  };
  // 1) identified people and the book's own club field
  for (const r of rows) {
    const res = r.result;
    const ident = res && (res.category === "tm_profile" || res.category === "to_verify") && res.profile !== "ex_player" && res.profile !== "deceased";
    const cur = ident ? res?.currentClub : null;
    const ai = r.orgAi?.club ?? null;
    const name = cur && !isCountry(cur) ? cur : ai && !isCountry(ai) ? ai : r.club && !isCountry(r.club) ? r.club : null;
    const key = name ? clubKey(name) : null;
    const extra = { fn: r.orgAi?.fn ?? null, country: r.orgAi?.country ?? null };
    if (!name || !key) continue;
    out.set(r.id, { club: name, key, via: cur === name ? "tm" : ai === name ? "ai" : "book", ...extra });
    note(key, name);
  }
  // 2) labels that name a known club (tokens of the person's own name are ignored)
  const known = [...display.keys()].map((k) => ({ k, t: k.split(" ") })).sort((a, b) => b.t.length - a.t.length);
  for (const r of rows) {
    if (out.has(r.id) || !r.label) continue;
    const own = new Set(toks(r.name));
    const words = new Set(toks(r.label).filter((t) => !own.has(t)));
    const hit = known.find(({ t }) => t.every((x) => words.has(x)));
    if (!hit) continue;
    out.set(r.id, { club: "", key: hit.k, via: "label", fn: r.orgAi?.fn ?? null, country: r.orgAi?.country ?? null });
  }
  // display name per key: the most frequent spelling
  const best = new Map<string, string>();
  for (const [k, m] of display) best.set(k, [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]);
  for (const o of out.values()) o.club = best.get(o.key) ?? o.club;
  return out;
}
