import { phoneCountries, sameCountry } from "./phoneCountry";
import { apiFootballEnabled, coachCurrent, fetchStatus, searchProfiles, type AfCandidate, type AfStatus } from "./apifootball";
import { mapLimit } from "./http";
import { cacheKey, coreTokens, nameSimilarity, normalizeName } from "./normalize";
import { cleanName, CLUBWORDS, COUNTRY, detectRole, normText } from "./roles";
import { getPeople, searchMap, searchQids, tmManagerUrl, tmPlayerUrl, type Spell, type WikidataPerson } from "./wikidata";
import type { Candidate, ContactInput, ContactResult, Profile } from "./types";

export const MATCH_THRESHOLD = 0.85;

export type Deps = {
  search: (names: string[]) => Promise<string[]>;
  people: (qids: string[]) => Promise<WikidataPerson[]>;
  afSearch: ((name: string) => Promise<AfCandidate[]>) | null;
  afStatus: ((p: AfCandidate) => Promise<AfStatus>) | null;
  afCoach?: ((name: string, birthDate: string) => Promise<{ team: string; since: string | null } | null>) | null;
  cacheGet: (key: string) => Promise<Omit<ContactResult, "ref" | "name"> | null>;
  cacheSet: (key: string, value: Omit<ContactResult, "ref" | "name">) => Promise<void>;
  now: () => Date;
};

export function defaultDeps(cache: Pick<Deps, "cacheGet" | "cacheSet">): Deps {
  const af = apiFootballEnabled();
  return { search: searchQids, people: getPeople, afSearch: af ? searchProfiles : null, afStatus: af ? fetchStatus : null, afCoach: af ? coachCurrent : null, now: () => new Date(), ...cache };
}

export function noCache(deps: Deps): Deps {
  return { ...deps, cacheGet: async () => null };
}

const round = (n: number) => Math.round(n * 100) / 100;
const yr = (d: string | null | undefined) => (d ? d.slice(0, 4) : null);

export function ageOf(birth: string | null, now: Date): number | null {
  if (!birth) return null;
  const b = new Date(birth + "T00:00:00Z");
  if (isNaN(b.getTime())) return null;
  let a = now.getUTCFullYear() - b.getUTCFullYear();
  if (now.getUTCMonth() < b.getUTCMonth() || (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

const GENERIC = new Set(["the", "and", "club", "football", "futbol", "fussball", "national", "team", "under", "olympic", "men", "women", "agency", "sports", "academy", "deportivo", "union", "racing", "futebol", "clube", "esporte"]);

/** National side from Wikidata player spells: latest senior side, else latest youth side. */
export function wikidataNationalTeam(p: WikidataPerson): import("./types").NationalTeam | null {
  const nat = p.spells.filter((s) => s.kind === "player" && s.national);
  const country = (s: Spell) => s.country ?? s.team.replace(/\s+(men's\s+)?(national|olympic).*$/i, "").replace(/\s+(U-?\d\d|under-\d\d).*$/i, "").trim();
  const youth = (s: Spell) => /\bU-?\d\d\b|under-\d\d|olympic/i.test(s.team);
  const key = (s: Spell) => s.end ?? (s.start ? "9999" : "") + (s.start ?? "");
  const best = nat.filter((s) => !youth(s)).sort((a, b) => key(b).localeCompare(key(a)))[0] ?? nat.sort((a, b) => key(b).localeCompare(key(a)))[0];
  const c = best ? country(best) : "";
  return c ? { country: c, senior: !youth(best!), source: "wikidata" } : null;
}

/** Career teams whose distinctive words appear in the contact's label / club hints. */
export function teamHits(p: WikidataPerson, hint: string): string[] {
  const hits: string[] = [];
  for (const s of p.spells) {
    if (s.national) continue;
    const toks = normText(s.team).split(" ").filter((t) => t.length > 2 && !CLUBWORDS.has(t) && !COUNTRY.has(t) && !GENERIC.has(t));
    if (toks.some((t) => new RegExp(`(?<![a-z])${t}(?![a-z])`).test(hint))) hits.push(s.team);
  }
  return hits;
}

/** Current status from career spells. National-team spells count for coaches, not for players. */
export function statusOf(p: WikidataPerson, now: Date): { text: string; club: string | null; since: string | null; profile: Profile; country?: string | null; league?: string | null } {
  if (p.deathDate) return { text: `Décédé (${yr(p.deathDate)})`, club: null, since: null, profile: "deceased" };
  const age = ageOf(p.birthDate, now);
  const youth = (s: Spell) => /\bU-?\d\d\b|under-\d\d|olympic/i.test(s.team);
  const sp = p.spells.filter((s) => (s.kind !== "player" || !s.national) && !(s.kind === "player" && youth(s)));
  const open = (k: Spell["kind"]) => sp.filter((s) => s.kind === k && !s.end).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""));
  const [oc, opos, oe, op] = [open("coach"), open("position"), open("employer"), open("player")];
  if (oc[0]) return { text: `Entraîneur – ${oc[0].team}`, club: oc[0].team, since: yr(oc[0].start), profile: "coach", country: oc[0].country, league: oc[0].league };
  const off = opos[0] ?? oe[0];
  if (off) return { text: `En poste – ${off.team}`, club: off.team, since: yr(off.start), profile: "official", country: off.country, league: off.league };
  if (op[0] && (age === null || age <= 39)) {
    const stale = op[0].start && Number(op[0].start.slice(0, 4)) < now.getUTCFullYear() - 8;
    if (!stale) return { text: `Joueur – ${op[0].team}`, club: op[0].team, since: yr(op[0].start), profile: "player", country: op[0].country, league: op[0].league };
  }
  const ended = sp.filter((s) => s.end).sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
  const last = ended[0] ?? op[0];
  if (last) {
    const y = yr(last.end) ?? yr(last.start);
    if (age !== null && age >= 36 && last.kind === "player") return { text: `Ancien joueur (dernier club : ${last.team}${y ? ", " + y : ""})`, club: null, since: null, profile: "ex_player" };
    return { text: `Dernier poste connu : ${last.team}${y ? ` (${last.end ? "jusqu’en" : "depuis"} ${y})` : ""}`, club: null, since: null, profile: "unknown" };
  }
  return { text: p.description ? `Statut non renseigné (Wikidata : ${p.description})` : "Statut non renseigné", club: null, since: null, profile: "unknown" };
}

const clubToks = (s: string) => normText(s).split(" ").filter((t) => t.length > 2 && !CLUBWORDS.has(t) && !GENERIC.has(t));
/** "Paris Saint Germain" ≈ "Paris Saint-Germain FC", "Atalanta" ≈ "Atalanta BC". */
export function sameClub(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = clubToks(a), y = new Set(clubToks(b));
  return x.length > 0 && x.filter((t) => y.has(t)).length >= Math.min(x.length, y.size, 2);
}
const spellFor = (p: WikidataPerson, club: string) => p.spells.filter((x) => (x.country || x.league) && sameClub(club, x.team)).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];

/** Goalkeeper / defender / midfielder / forward, from Wikidata positions or API-Football. */
export function positionGroup(positions: string[], af?: string | null): "GK" | "DF" | "MF" | "FW" | null {
  const t = [af ?? "", ...positions].join(" ").toLowerCase();
  if (/goalkeeper|gardien|portero|torwart/.test(t)) return "GK";
  if (/attacker|forward|striker|winger|wing\b|centre-forward|second striker|attaquant/.test(t)) return "FW";
  if (/midfield|wing half|playmaker|regista|milieu/.test(t)) return "MF";
  if (/defender|back|sweeper|libero|défenseur/.test(t)) return "DF";
  return null;
}

function displayName(p: WikidataPerson, contact: string): string {
  const latin = p.names.filter((n) => /^[A-Za-zÀ-ɏ .'’-]+$/.test(n));
  if (latin.includes(p.label)) return p.label;
  return latin.sort((a, b) => nameSimilarity(contact, b) - nameSimilarity(contact, a))[0] ?? p.label;
}

function tmLinks(p: WikidataPerson, preferStaff: boolean): [string | null, string | null] {
  const pl = p.tmPlayerId ? tmPlayerUrl(p.tmPlayerId) : null;
  const mg = p.tmManagerId ? tmManagerUrl(p.tmManagerId) : null;
  const primary = preferStaff && mg ? mg : pl ?? mg;
  return [primary, pl && mg ? (primary === mg ? pl : mg) : null];
}

/** Search variants for a contact: the cleaned name and its first two tokens. */
export function variants(c: ContactInput): string[] {
  const names = [c.name, ...(c.label ? [cleanName(c.label).name] : [])];
  const out: string[] = [];
  for (const n of names) {
    const t = n.replace(/\s+/g, " ").trim().split(" ");
    if (t.length < 2 || n.length < 5) continue;
    out.push(t.join(" "));
    if (t.length > 2) out.push(t.slice(0, 2).join(" "));
  }
  return [...new Set(out)].slice(0, 3);
}

export async function classifyOne(c: ContactInput, deps: Deps): Promise<ContactResult> {
  const key = [cacheKey(c.name, c.birthYear), c.club ? normalizeName(c.club) : "", c.label ? normText(c.label) : "", c.pinWikidataId ?? "", c.pinApiFootballId ?? "", (c.excludeQids ?? []).join(","), phoneCountries(c.phones).join(",")].join("|");
  const cached = await deps.cacheGet(key);
  if (cached) return { ...cached, ref: c.ref, name: c.name };

  const now = deps.now();
  const role = c.role ?? (c.label ? detectRole(c.label) : "unknown");
  const hint = normText([c.label ?? "", c.club ?? "", ...(c.label ? cleanName(c.label).hints : [])].join(" "));
  const sources = ["wikidata"];
  const names = [c.name, ...variants(c)];

  const vs = variants(c);
  const qids = vs.length ? await deps.search(vs) : [];
  let people = qids.length ? await deps.people(qids.slice(0, 40)) : [];
  if (c.pinWikidataId) people = people.filter((p) => p.wikidataId === c.pinWikidataId);
  if (c.excludeQids?.length) people = people.filter((p) => !c.excludeQids!.includes(p.wikidataId));
  const phoneNat = phoneCountries(c.phones);

  type Scored = { p: WikidataPerson; score: number; teams: string[]; nat: boolean; phone: boolean };
  const scored: Scored[] = [];
  for (const p of people) {
    const score = c.pinWikidataId ? 0.99 : Math.max(0, ...names.flatMap((n) => p.names.map((pn) => nameSimilarity(n, pn))));
    if (score < MATCH_THRESHOLD) continue;
    let s: Scored = { p, score, teams: teamHits(p, hint), nat: false, phone: sameCountry(p.nationality, phoneNat) };
    if (p.nationality) s.nat = new RegExp(`(?<![a-z])${normText(p.nationality)}(?![a-z])`).test(hint);
    if (c.birthYear && p.birthDate && Number(p.birthDate.slice(0, 4)) !== c.birthYear) continue;
    scored.push(s);
  }
  scored.sort((a, b) => Number(b.teams.length > 0) - Number(a.teams.length > 0) || b.score - a.score || Number(b.nat) - Number(a.nat) || Number(b.phone) - Number(a.phone));

  let pick: Scored | null = null;
  if (scored.length === 1) pick = scored[0];
  else if (scored.length > 1) {
    const withTeam = scored.filter((x) => x.teams.length);
    if (withTeam.length === 1) pick = withTeam[0];
    else if (scored[0].score >= 0.97 && scored[1].score < 0.9) pick = scored[0];
    else {
      // Tie-breaker: exactly one namesake from the country of the contact's phone number.
      const byPhone = scored.filter((x) => x.phone && x.score >= 0.95);
      if (byPhone.length === 1) pick = byPhone[0];
    }
  }

  let result: Omit<ContactResult, "ref" | "name">;
  const nowIso = now.toISOString();

  if (pick) {
    const p = pick.p;
    const st = statusOf(p, now);
    let confidenceLabel = pick.teams.length ? "Élevée (club concordant)" : pick.nat ? "Bonne (nationalité concordante)" : pick.score >= 0.97 && coreTokens(c.name).length >= 2 ? "Moyenne (nom exact, à confirmer)" : "Faible (nom proche, à vérifier)";
    const conflict = ["agent", "director", "scout", "staff", "coach"].includes(role) && st.profile === "player" && !pick.teams.length;
    if (conflict) confidenceLabel += " ; rôle du carnet ≠ joueur en activité";
    const preferStaff = ["coach", "director", "scout", "staff", "agent"].includes(role) || ["coach", "official", "ex_player"].includes(st.profile);
    const [tm1, tm2] = tmLinks(p, preferStaff);

    // Optional live enrichment for active players (API-Football, matched by exact birth date)
    let af: AfCandidate | null = null;
    let afStatus: AfStatus | null = null;
    let afCheckedAt: string | null = null;
    if (deps.afSearch && deps.afStatus && st.profile === "player" && p.birthDate) {
      try {
        // Same person as last run (same birth date): reuse the matched id instead of searching again.
        const known = c.knownAf && c.knownAf.birth?.date === p.birthDate ? { ...c.knownAf, injured: null, score: 1 } : null;
        af = known ?? (await deps.afSearch(displayName(p, c.name))).find((x) => x.score >= 0.75 && x.birth?.date === p.birthDate) ?? null;
        if (af) { afStatus = await deps.afStatus(af); sources.push("api-football"); }
        afCheckedAt = nowIso;
      } catch { /* enrichment is best effort */ }
    }
    let coachNow: { team: string; since: string | null } | null = null;
    if (deps.afCoach && st.profile === "coach" && p.birthDate) {
      try {
        coachNow = await deps.afCoach(displayName(p, c.name), p.birthDate);
        if (coachNow) sources.push("api-football");
      } catch { /* best effort */ }
    }
    const club = afStatus?.freeAgentSince ? null : afStatus?.currentClub ?? coachNow?.team ?? st.club;
    result = {
      category: conflict || confidenceLabel.startsWith("Faible") ? "to_verify" : "tm_profile",
      profile: st.profile,
      statusText: afStatus?.freeAgentSince ? `Libre, sans club depuis ${new Date(afStatus.freeAgentSince + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}` : afStatus?.currentClub ? `Joueur – ${afStatus.currentClub}${afStatus.injury ? ` (blessé${afStatus.injury.reason ? ` : ${afStatus.injury.reason}` : ""})` : ""}` : coachNow ? `Entraîneur – ${coachNow.team}` : st.text,
      matchedName: displayName(p, c.name),
      confidence: round(pick.score),
      confidenceLabel,
      transfermarktUrl: tm1,
      transfermarktUrl2: tm2,
      transfermarktId: p.tmPlayerId ?? p.tmManagerId,
      altProfile: tm1 ? null : p.altProfiles[0] ?? null,
      wikidataId: p.wikidataId,
      apiFootballId: af?.id ?? null,
      afProfile: af && afStatus ? { id: af.id, name: af.name, firstname: af.firstname, lastname: af.lastname, birth: af.birth, nationality: af.nationality, photo: af.photo, position: af.position ?? null } : null,
      afCheckedAt,
      birthDate: p.birthDate,
      age: ageOf(p.birthDate, now),
      nationality: p.nationality,
      nationalTeam: afStatus?.nationalTeam ?? wikidataNationalTeam(p),
      position: p.positions.slice(0, 2).join(", ") || null,
      positionGroup: positionGroup(p.positions, af?.position ?? null),
      clubCountry: (afStatus?.currentClub ? spellFor(p, afStatus.currentClub)?.country : null) ?? (afStatus?.currentClub && !sameClub(afStatus.currentClub, st.club) ? null : st.country ?? null),
      league: (afStatus?.currentClub ? spellFor(p, afStatus.currentClub)?.league : null) ?? (afStatus?.currentClub && !sameClub(afStatus.currentClub, st.club) ? null : st.league ?? null),
      currentClub: club,
      since: afStatus ? null : coachNow ? coachNow.since : st.since,
      lastTransfer: afStatus?.lastTransfer ?? null,
      injured: afStatus?.injured ?? null,
      photo: p.image ?? af?.photo ?? null,
      sources,
      statusCheckedAt: nowIso,
      note: afStatus || coachNow ? null : "Statut issu de Wikidata : vérifier sur la fiche Transfermarkt (retard possible).",
    };
  } else if (scored.length > 1) {
    result = {
      category: "ambiguous",
      confidence: round(scored[0].score),
      sources,
      statusCheckedAt: nowIso,
      candidates: scored.slice(0, 5).map((x): Candidate => {
        const st = statusOf(x.p, now);
        return { name: displayName(x.p, c.name), birthDate: x.p.birthDate, nationality: x.p.nationality, club: st.club ?? x.p.spells[0]?.team ?? null, transfermarktUrl: tmLinks(x.p, role !== "player")[0], altProfile: x.p.altProfiles[0] ?? null, wikidataId: x.p.wikidataId, score: round(x.score) };
      }),
      note: "Plusieurs personnes portent ce nom : choisissez la bonne (année de naissance ou club).",
    };
  } else {
    result = { category: "not_found", confidence: 0, sources, statusCheckedAt: nowIso, note: null };
  }

  await deps.cacheSet(key, result);
  return { ...result, ref: c.ref, name: c.name };
}

/** Batch the Wikidata calls for a set of contacts: one search, one people fetch, then classify from memory. */
async function prefetch(contacts: ContactInput[], deps: Deps): Promise<Deps> {
  if (deps.search !== searchQids || deps.people !== getPeople) return deps;
  const names = contacts.flatMap(variants);
  const map = await searchMap(names);
  const qids = [...new Set([...map.values()].flat())];
  const people = new Map((await getPeople(qids)).map((p) => [p.wikidataId, p]));
  return {
    ...deps,
    search: async (ns) => [...new Set(ns.flatMap((n) => map.get(n) ?? []))],
    people: async (qs) => qs.map((q) => people.get(q)).filter((p): p is WikidataPerson => !!p),
  };
}

export async function classifyMany(contacts: ContactInput[], deps0: Deps): Promise<{ results: ContactResult[]; failed: string[] }> {
  const failed: string[] = [];
  let deps = deps0;
  try {
    deps = await prefetch(contacts, deps0);
  } catch (err) {
    console.error("prefetch failed, falling back to per-contact calls", err instanceof Error ? err.message : err);
  }
  const out = await mapLimit(contacts, 3, async (c) => {
    try {
      return await classifyOne(c, deps);
    } catch (err) {
      console.error("classify failed", c.ref, err instanceof Error ? err.message : err);
      failed.push(c.ref);
      return null;
    }
  });
  return { results: out.filter((r): r is ContactResult => r !== null), failed };
}
