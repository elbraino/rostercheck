import { fetchJson } from "./http";

/**
 * Wikidata (CC0) holds the official Transfermarkt IDs: P2446 (player) and P2447 (manager/staff).
 * We search people who have one of them, then read their career spells to infer a current status.
 * transfermarkt.com itself is never called.
 */
const ENDPOINT = "https://query.wikidata.org/sparql";
const UA = "RosterCheck/0.2 (contact: rachid@nowisor.com) football-agent contact classifier";
const NATIONAL = "wd:Q6979593 wd:Q1194951 wd:Q23759293 wd:Q23904673 wd:Q26887310 wd:Q26849042 wd:Q60770271 wd:Q105593931";

/** Wikidata "unknown value" dates come back as genid URIs: treat them as absent. */
const isoDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export type Spell = { kind: "player" | "coach" | "employer" | "position"; team: string; start: string | null; end: string | null; national: boolean; country?: string | null; league?: string | null };
export type WikidataPerson = {
  wikidataId: string;
  label: string;
  names: string[];
  description: string | null;
  tmPlayerId: string | null;
  tmManagerId: string | null;
  birthDate: string | null;
  deathDate: string | null;
  nationality: string | null;
  positions: string[];
  spells: Spell[];
  /** Wikimedia Commons portrait (P18), as a small thumbnail URL. */
  image: string | null;
  /** Fallback profiles when there is no Transfermarkt ID, best first. */
  altProfiles: Array<{ source: string; url: string }>;
};

type Binding = Record<string, { value: string } | undefined>;
const lit = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, " ") + '"';
const qidOf = (uri: string) => uri.slice(uri.lastIndexOf("/") + 1);

/** Commons file URL (Special:FilePath/…) → 128 px thumbnail served by Wikimedia. */
/** Senior men's league only (clubs often list their women's, youth or reserve leagues too). */
const menLeague = (v?: string) => (v && !/^Q\d+$/.test(v) && !/women|féminin|feminin|frauen|femenin|femminile|kvinn|youth|jeunes|u-?\d\d|under-\d\d|reserve|réserve|amateur/i.test(v) ? (/championnat d'italie/i.test(v) ? "Serie A" : v) : null);

export const commonsThumb = (url: string) => url.replace(/^http:/, "https:") + (url.includes("?") ? "&" : "?") + "width=128";

/** QID → portrait thumbnail, for backfilling existing results. */
export async function imagesFor(qids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < qids.length; i += 200) {
    const vals = qids.slice(i, i + 200).map((q) => "wd:" + q).join(" ");
    for (const r of await sparql(`SELECT ?item ?img WHERE { VALUES ?item { ${vals} } ?item wdt:P18 ?img }`)) {
      const q = qidOf(r.item!.value);
      if (r.img?.value && !out.has(q)) out.set(q, commonsThumb(r.img.value));
    }
  }
  return out;
}

export const tmPlayerUrl = (id: string) => `https://www.transfermarkt.com/-/profil/spieler/${encodeURIComponent(id)}`;
export const tmManagerUrl = (id: string) => `https://www.transfermarkt.com/-/profil/trainer/${encodeURIComponent(id)}`;

async function sparql(query: string, timeoutMs = 25000): Promise<Binding[]> {
  const data = await fetchJson<{ results: { bindings: Binding[] } }>(
    ENDPOINT,
    { method: "POST", headers: { Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA }, body: new URLSearchParams({ query, format: "json" }).toString() },
    timeoutMs,
  );
  return data.results.bindings;
}

export function searchQuery(names: string[]): string {
  return `SELECT DISTINCT ?name ?title WHERE { VALUES ?name { ${names.map(lit).join(" ")} }
  BIND(CONCAT(?name, " haswbstatement:P2446|P2447|P5750|P2369|P2020") AS ?s)
  SERVICE wikibase:mwapi { bd:serviceParam wikibase:api "Search"; wikibase:endpoint "www.wikidata.org"; mwapi:srsearch ?s; mwapi:srlimit "6". ?title wikibase:apiOutput mwapi:title. } }`;
}

/** Full-text, accent-folded search restricted to people with a Transfermarkt ID: name → QIDs. */
export async function searchMap(names: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const uniq = [...new Set(names)];
  for (let i = 0; i < uniq.length; i += 40) {
    const rows = await sparql(searchQuery(uniq.slice(i, i + 40)));
    for (const r of rows) {
      const n = r.name?.value, q = r.title?.value;
      if (!n || !q || !/^Q\d+$/.test(q)) continue;
      const l = out.get(n) ?? [];
      if (!l.includes(q)) l.push(q);
      out.set(n, l);
    }
  }
  return out;
}

export async function searchQids(names: string[]): Promise<string[]> {
  return [...new Set([...(await searchMap(names)).values()].flat())];
}

export async function getPeople(qids: string[]): Promise<WikidataPerson[]> {
  if (!qids.length) return [];
  if (qids.length > 80) {
    const out: WikidataPerson[] = [];
    for (let i = 0; i < qids.length; i += 80) out.push(...(await getPeople(qids.slice(i, i + 80))));
    return out;
  }
  const vals = qids.map((q) => "wd:" + q).join(" ");
  const [core, names, spells] = await Promise.all([
    sparql(`SELECT ?item ?label ?desc ?tmp ?tmm ?dob ?dod ?img ?fbr ?sw ?wf ?wpen ?wpfr ?natLabel ?posLabel WHERE { VALUES ?item { ${vals} }
      OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) IN ("en","mul")) }
      OPTIONAL { ?item schema:description ?desc FILTER(LANG(?desc)="en") }
      OPTIONAL { ?item wdt:P2446 ?tmp } OPTIONAL { ?item wdt:P2447 ?tmm }
      OPTIONAL { ?item wdt:P569 ?dob } OPTIONAL { ?item wdt:P570 ?dod } OPTIONAL { ?item wdt:P18 ?img }
      OPTIONAL { ?item wdt:P5750 ?fbr } OPTIONAL { ?item wdt:P2369 ?sw } OPTIONAL { ?item wdt:P2020 ?wf }
      OPTIONAL { ?wpen schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> }
      OPTIONAL { ?wpfr schema:about ?item; schema:isPartOf <https://fr.wikipedia.org/> }
      OPTIONAL { ?item wdt:P1532 ?nat } OPTIONAL { ?item wdt:P413 ?pos }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr,de,es". ?nat rdfs:label ?natLabel. ?pos rdfs:label ?posLabel. } }`),
    sparql(`SELECT ?item ?n WHERE { VALUES ?item { ${vals} } { ?item rdfs:label ?n } UNION { ?item skos:altLabel ?n }
      FILTER(LANG(?n) IN ("en","fr","de","es","it","pt","tr","nl","mul","pl","ro","sv","da","hr","cs","hu")) }`),
    sparql(`SELECT ?item ?kind ?teamLabel ?start ?end ?nat ?ctryLabel ?leagueLabel WHERE { VALUES ?item { ${vals} }
      { ?item p:P54 ?st . ?st ps:P54 ?team . BIND("player" AS ?kind) }
      UNION { ?item p:P6087 ?st . ?st ps:P6087 ?team . BIND("coach" AS ?kind) }
      UNION { ?item p:P108 ?st . ?st ps:P108 ?team . BIND("employer" AS ?kind) }
      UNION { ?item p:P39 ?st . ?st pq:P642|pq:P2389 ?team . BIND("position" AS ?kind) }
      OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
      BIND(EXISTS { ?team wdt:P31 ?t . VALUES ?t { ${NATIONAL} } } AS ?nat)
      OPTIONAL { ?team wdt:P17 ?ctry } OPTIONAL { ?team wdt:P118 ?league }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr,de,es,it,pt,tr". ?team rdfs:label ?teamLabel. ?ctry rdfs:label ?ctryLabel. ?league rdfs:label ?leagueLabel. } }`),
  ]);
  const people = new Map<string, WikidataPerson>();
  const get = (q: string) => {
    let p = people.get(q);
    if (!p) people.set(q, (p = { wikidataId: q, label: q, names: [], description: null, tmPlayerId: null, tmManagerId: null, birthDate: null, deathDate: null, nationality: null, positions: [], spells: [], image: null, altProfiles: [] }));
    return p;
  };
  for (const r of core) {
    const p = get(qidOf(r.item!.value));
    if (r.label?.value && p.label === p.wikidataId) p.label = r.label.value;
    p.description ??= r.desc?.value ?? null;
    p.tmPlayerId ??= r.tmp?.value ?? null;
    p.tmManagerId ??= r.tmm?.value ?? null;
    if (r.dob?.value) p.birthDate = r.dob.value.slice(0, 10);
    if (r.dod?.value) p.deathDate = r.dod.value.slice(0, 10);
    if (r.img?.value && !p.image) p.image = commonsThumb(r.img.value);
    const addAlt = (source: string, url: string) => { if (!p.altProfiles.some((a) => a.source === source)) p.altProfiles.push({ source, url }); };
    if (r.fbr?.value) addAlt("FBref", `https://fbref.com/en/players/${encodeURIComponent(r.fbr.value)}/`);
    if (r.sw?.value) addAlt("Soccerway", `https://int.soccerway.com/players/-/${encodeURIComponent(r.sw.value)}/`);
    if (r.wf?.value) addAlt("WorldFootball", `https://www.worldfootball.net/player_summary/${encodeURIComponent(r.wf.value)}/`);
    if (r.wpfr?.value) addAlt("Wikipédia", r.wpfr.value);
    else if (r.wpen?.value) addAlt("Wikipedia", r.wpen.value);
    p.nationality ??= r.natLabel?.value ?? null;
    if (r.posLabel?.value && !p.positions.includes(r.posLabel.value)) p.positions.push(r.posLabel.value);
  }
  for (const r of names) {
    const p = get(qidOf(r.item!.value));
    if (r.n?.value && !p.names.includes(r.n.value)) p.names.push(r.n.value);
  }
  for (const r of spells) {
    const team = r.teamLabel?.value;
    if (!team || /^Q\d+$/.test(team)) continue;
    const person = get(qidOf(r.item!.value));
    const dup = person.spells.find((x) => x.kind === r.kind!.value && x.team === team && x.start === isoDate(r.start?.value) && x.end === isoDate(r.end?.value));
    if (dup) { dup.country ??= r.ctryLabel?.value && !/^Q\d+$/.test(r.ctryLabel.value) ? r.ctryLabel.value : null; dup.league ??= menLeague(r.leagueLabel?.value); continue; }
    person.spells.push({
      kind: r.kind!.value as Spell["kind"], team,
      start: isoDate(r.start?.value), end: isoDate(r.end?.value),
      national: r.nat?.value === "true",
      country: r.ctryLabel?.value && !/^Q\d+$/.test(r.ctryLabel.value) ? r.ctryLabel.value : null,
      league: menLeague(r.leagueLabel?.value),
    });
  }
  for (const p of people.values()) if (!p.names.length) p.names.push(p.label);
  const ORDER = ["FBref", "Soccerway", "WorldFootball", "Wikipédia", "Wikipedia"];
  for (const p of people.values()) p.altProfiles.sort((a, b) => ORDER.indexOf(a.source) - ORDER.indexOf(b.source));
  // Keep people with a Transfermarkt ID or, failing that, a football database profile (not just Wikipedia).
  return [...people.values()].filter((p) => p.tmPlayerId || p.tmManagerId || p.altProfiles.some((a) => !a.source.startsWith("Wiki")));
}

/** Transfermarkt profile URL → Wikidata QID (player P2446 or staff P2447), or null. */
export async function qidForTransfermarktUrl(url: string): Promise<string | null> {
  const m = url.match(/transfermarkt\.[a-z.]+\/[^?#]*\/(spieler|trainer|mitarbeiter)\/(\d+)/i);
  if (!m) return null;
  const prop = m[1].toLowerCase() === "spieler" ? "P2446" : "P2447";
  const rows = await sparql(`SELECT ?item WHERE { ?item wdt:${prop} ${lit(m[2])} } LIMIT 1`, 15000);
  const v = rows[0]?.item?.value;
  return v ? qidOf(v) : null;
}
