import { q } from "./db";
import { fetchJson, UpstreamError } from "./http";
import { nameSimilarity, searchTerm } from "./normalize";
import type { NationalTeam } from "./types";

/** API-Football v3 (api-sports.io). Licensed data; key stays server-side. */
const BASE = "https://v3.football.api-sports.io";

export type AfProfile = {
  id: number;
  name: string;
  firstname: string | null;
  lastname: string | null;
  birth: { date: string | null; country: string | null };
  nationality: string | null;
  injured: boolean | null;
  photo: string | null;
  position?: string | null;
};

export type AfCandidate = AfProfile & { score: number };

export type AfStatus = {
  currentClub: string | null;
  /** Contract ended / released: no club since this date. */
  freeAgentSince?: string | null;
  /** Latest injury report (last 30 days). */
  injury?: { reason: string | null; date: string } | null;
  lastSeason: number | null;
  /** The club comes from API-Football's current squad lists (most reliable signal). */
  inSquad?: boolean;
  nationalTeam?: NationalTeam | null;
  lastTransfer: { date: string; from: string | null; to: string | null; type: string | null } | null;
  injured: boolean | null;
};

type Envelope<T> = { response: T; errors: unknown; results: number };

export function apiFootballEnabled(): boolean {
  return Boolean(process.env.API_FOOTBALL_KEY);
}

const recent: number[] = [];
const envInt = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };

/**
 * Limits API-Football reports on every response (plan per day and per minute, what is left today).
 * They cap the env settings, so a plan change or calls made elsewhere with the same key are respected.
 */
const live: { perDay: number | null; perMinute: number | null; remainingDay: number | null; at: number } = { perDay: null, perMinute: null, remainingDay: null, at: 0 };
function readLimits(res: Response) {
  const n = (h: string) => { const v = Number(res.headers.get(h)); return Number.isFinite(v) && res.headers.get(h) !== null ? v : null; };
  live.perDay = n("x-ratelimit-requests-limit") ?? live.perDay;
  live.remainingDay = n("x-ratelimit-requests-remaining") ?? live.remainingDay;
  live.perMinute = n("x-ratelimit-limit") ?? live.perMinute;
  live.at = Date.now();
}
/** Calls kept back for the plan's own margin (API-Football's day resets at 00:00 UTC, like ours). */
const HARD_STOP_REMAINING = 30;

/** Daily budget for this app: AF_DAILY (default 95, free plan), never above the plan's own daily limit. */
export function afDailyBudget(): number {
  const env = envInt("AF_DAILY", 95);
  return live.perDay ? Math.min(env, live.perDay) : env;
}
/** Share of the daily budget the background refresh may use; the rest stays for imports and manual checks. */
export function afBackgroundShare(): number {
  const pct = Number(process.env.AF_BACKGROUND_PCT ?? 85);
  return Number.isFinite(pct) && pct > 0 && pct <= 100 ? pct / 100 : 0.85;
}
export function afLiveLimits() { return { ...live }; }

/** Plan guards: per-minute spacing (AF_RPM, capped by the plan's reported limit) and the daily budget. */
async function budget(): Promise<void> {
  const rpm = Math.max(1, Math.min(envInt("AF_RPM", 10), live.perMinute ? Math.floor(live.perMinute * 0.9) : Infinity));
  if (live.remainingDay !== null && live.remainingDay <= HARD_STOP_REMAINING && Date.now() - live.at < 30 * 60_000) throw new UpstreamError("API-Football: plan daily limit almost reached");
  for (;;) {
    const now = Date.now();
    while (recent.length && now - recent[0] > 60_000) recent.shift();
    if (recent.length < rpm) break;
    const wait = 60_000 - (now - recent[0]) + 50;
    if (wait > 8_000) throw new UpstreamError("API-Football: per-minute budget reached");
    await new Promise((r) => setTimeout(r, wait));
  }
  const iso = new Date().toISOString();
  // One statement bumps both the day and the hour counters.
  const rows = await q<{ key: string; n: number }>(
    `INSERT INTO rc_cache (key, payload, fetched_at) VALUES ($1, '{"n":1}', now()), ($2, '{"n":1}', now())
     ON CONFLICT (key) DO UPDATE SET payload = jsonb_build_object('n', (rc_cache.payload->>'n')::int + 1), fetched_at = now()
     RETURNING key, (payload->>'n')::int AS n`,
    [`af:${iso.slice(0, 10)}`, `afh:${iso.slice(0, 13)}`],
  );
  const day = rows.find((r) => r.key.startsWith("af:"))?.n ?? 0;
  if (day > afDailyBudget()) throw new UpstreamError("API-Football: daily budget reached");
  recent.push(Date.now());
}

export async function afUsedThisHour(): Promise<number> {
  const [row] = await q<{ n: number }>("SELECT (payload->>'n')::int AS n FROM rc_cache WHERE key = $1", [`afh:${new Date().toISOString().slice(0, 13)}`]);
  return row?.n ?? 0;
}

/**
 * Calls the background refresh may still make this hour: the background share of today's budget
 * not yet spent, spread evenly over the hours left in the UTC day (so the quota lasts all day).
 */
export async function afHourlyAllowance(): Promise<{ allowance: number; target: number; usedHour: number; usedDay: number }> {
  const [usedDay, usedHour] = await Promise.all([afUsedToday(), afUsedThisHour()]);
  const hoursLeft = 24 - new Date().getUTCHours(); // includes the current hour
  const pool = Math.floor(afDailyBudget() * afBackgroundShare()) - (usedDay - usedHour);
  const target = Math.max(0, Math.floor(pool / hoursLeft));
  return { allowance: Math.max(0, target - usedHour), target, usedHour, usedDay };
}

export async function afUsedToday(): Promise<number> {
  const [row] = await q<{ n: number }>("SELECT (payload->>'n')::int AS n FROM rc_cache WHERE key = $1", [`af:${new Date().toISOString().slice(0, 10)}`]);
  return row?.n ?? 0;
}

async function call<T>(path: string, params: Record<string, string | number>): Promise<T> {
  const key = process.env.API_FOOTBALL_KEY;
  if (!key) throw new UpstreamError("API_FOOTBALL_KEY not configured");
  await budget();
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const data = await fetchJson<Envelope<T>>(`${BASE}/${path}?${qs}`, { headers: { "x-apisports-key": key } }, 8000, readLimits);
  const errs = data.errors;
  const hasErrors = Array.isArray(errs) ? errs.length > 0 : errs && typeof errs === "object" && Object.keys(errs).length > 0;
  if (hasErrors) throw new UpstreamError(`API-Football: ${JSON.stringify(errs)}`);
  return data.response;
}

/** Football season label used by API-Football: 2026-27 season = 2026. */
export function currentSeason(now = new Date()): number {
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

export async function searchProfiles(name: string): Promise<AfCandidate[]> {
  const term = searchTerm(name);
  if (!term) return [];
  const rows = await call<Array<{ player: AfProfile } | AfProfile>>("players/profiles", { search: term });
  return rows
    .map((r) => ("player" in r ? r.player : r))
    .map((p) => ({ ...p, score: nameSimilarity(name, p.name ?? `${p.firstname ?? ""} ${p.lastname ?? ""}`) }))
    .map((p) => {
      const full = `${p.firstname ?? ""} ${p.lastname ?? ""}`.trim();
      return full ? { ...p, score: Math.max(p.score, nameSimilarity(name, full)) } : p;
    })
    .sort((a, b) => b.score - a.score);
}

const YOUTH_OR_NATIONAL = /\b(u-?\d{2}|under[- ]?\d{2}|olympic)\b/i;

/** Every country name (API-Football names national sides after the country, e.g. "Ivory Coast", "Congo DR"). */
const COUNTRY_TEAMS: Set<string> = (() => {
  const out = new Set<string>(["congo dr", "ivory coast", "cape verde islands", "usa", "korea republic", "south korea", "north korea", "chinese taipei", "türkiye", "turkiye", "bosnia", "faroe islands", "trinidad and tobago", "republic of ireland", "northern ireland", "scotland", "wales", "england", "kosovo", "curacao", "curaçao", "guinea-bissau", "equatorial guinea", "sao tome and principe", "palestine", "macedonia", "fyr macedonia", "czech republic", "czechia", "iran", "syria", "russia", "vietnam", "laos", "brunei", "eswatini", "swaziland", "gambia", "tanzania", "dr congo"]);
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      try { const n = dn.of(code); if (n && n !== code) out.add(n.toLowerCase()); } catch { /* not a region */ }
    }
  } catch { /* Intl unavailable: alias list only */ }
  return out;
})();
const isNationalTeam = (name: string) => COUNTRY_TEAMS.has(name.toLowerCase().replace(/\s+(u-?\d{2}|w|women)$/i, "").trim());

/**
 * National side from API-Football career teams (and current squads): latest senior side, else latest youth side
 * ("Morocco U23" → Morocco). A player who switched (e.g. Cameroon youth → Chad) gets the side he plays for now.
 */
export function nationalTeamOf(teams: Array<{ season: number; team: { name: string } }>, squads: string[] = []): NationalTeam | null {
  const youthRe = /\s+(u-?\d{2}|under[- ]?\d{2}|olympic)$/i;
  const rows = [...teams.map((t) => ({ name: t.team?.name ?? "", season: t.season })), ...squads.map((name) => ({ name, season: 9999 }))]
    .filter((t) => t.name && !/\b(w|women)$/i.test(t.name))
    .map((t) => ({ ...t, country: t.name.replace(youthRe, "").trim(), senior: !youthRe.test(t.name) }))
    .filter((t) => isNationalTeam(t.country));
  const best = rows.filter((t) => t.senior).sort((a, b) => b.season - a.season)[0] ?? rows.sort((a, b) => b.season - a.season)[0];
  return best ? { country: best.country, senior: best.senior, source: "api-football" } : null;
}

export function deriveStatus(
  teams: Array<{ season: number; team: { name: string } }>,
  transfers: Array<{ date: string; type: string | null; teams: { in: { name: string } | null; out: { name: string } | null } }>,
  profile: Pick<AfProfile, "nationality" | "injured" | "birth"> & Partial<Pick<AfProfile, "name" | "firstname" | "lastname">>,
  /** Teams whose current squad lists the player (players/squads), national and youth sides included. */
  squads: string[] = [],
): AfStatus {
  const national = new Set([profile.nationality, profile.birth?.country].filter(Boolean).map((s) => s!.toLowerCase()));
  const clubSeasons = teams.filter((t) => t.team?.name && !national.has(t.team.name.toLowerCase()) && !isNationalTeam(t.team.name) && !YOUTH_OR_NATIONAL.test(t.team.name));
  const lastSeason = clubSeasons.reduce<number | null>((m, t) => (m === null || t.season > m ? t.season : m), null);
  // API-Football records a release as a "Free agent" move whose destination is the player himself.
  const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const own = new Set([profile.name, profile.firstname, profile.lastname].filter(Boolean).flatMap((x) => fold(x!).split(/[^a-z]+/)).filter((t) => t.length >= 3));
  const isRelease = (t: (typeof transfers)[number]) =>
    /free agent|released|libre/i.test(t.type ?? "") && (!t.teams.in?.name || fold(t.teams.in.name).split(/[^a-z]+/).some((w) => own.has(w)));
  // Newest first; on the same day a move to a club beats the release (released by A and signed by B the same day).
  const latestTransfer = [...transfers].filter((t) => t.date).sort((a, b) => b.date.localeCompare(a.date) || Number(isRelease(a)) - Number(isRelease(b)))[0];

  let currentClub: string | null = null;
  if (lastSeason !== null) {
    const inLast = clubSeasons.filter((t) => t.season === lastSeason).map((t) => t.team.name);
    currentClub = inLast.length === 1 ? inLast[0] : inLast.find((n) => n === latestTransfer?.teams.in?.name) ?? inLast[inLast.length - 1];
  }
  if (latestTransfer?.teams.in?.name) {
    const transferSeason = currentSeason(new Date(latestTransfer.date + "T00:00:00Z"));
    if (lastSeason === null || transferSeason >= lastSeason) currentClub = latestTransfer.teams.in.name;
  }
  let released = Boolean(latestTransfer && isRelease(latestTransfer));
  if (released) {
    // Released, then signed elsewhere without a recorded transfer: a later season at a club means he is not free.
    const relSeason = currentSeason(new Date(latestTransfer!.date + "T00:00:00Z"));
    const later = clubSeasons.filter((t) => t.season > relSeason).sort((a, b) => b.season - a.season)[0];
    if (later) { released = false; currentClub = later.team.name; }
    else currentClub = null;
  }
  // Current squad lists beat history: a player listed in a club squad today is at that club, whatever the transfers say.
  const squadClubs = squads.filter((n) => n && !national.has(n.toLowerCase()) && !isNationalTeam(n) && !YOUTH_OR_NATIONAL.test(n));
  const inSquad = squadClubs.length > 0;
  if (inSquad) {
    released = false;
    currentClub = squadClubs.find((n) => n === latestTransfer?.teams.in?.name) ?? squadClubs.find((n) => n === currentClub) ?? squadClubs[0];
  }
  return {
    currentClub,
    inSquad,
    nationalTeam: nationalTeamOf(teams, squads),
    freeAgentSince: released ? latestTransfer!.date : null,
    lastSeason,
    lastTransfer: latestTransfer
      ? { date: latestTransfer.date, from: latestTransfer.teams.out?.name ?? null, to: latestTransfer.teams.in?.name ?? null, type: latestTransfer.type ?? null }
      : null,
    injured: profile.injured ?? null,
  };
}

type InjuryRow = { player?: { type?: string | null; reason?: string | null }; fixture?: { date?: string | null } };

async function latestInjury(id: number): Promise<AfStatus["injury"]> {
  if (process.env.AF_INJURIES === "0") return null;
  const rows = await call<InjuryRow[]>("injuries", { player: id, season: currentSeason() });
  const last = rows.filter((r) => r.fixture?.date).sort((a, b) => b.fixture!.date!.localeCompare(a.fixture!.date!))[0];
  if (!last || Date.now() - new Date(last.fixture!.date!).getTime() > 30 * 86400_000) return null;
  // Absences that are not injuries (squad choice, suspension, international duty…)
  if (/roster|coach|suspend|card|international|rest|personal|loan|not registered|inactive/i.test(`${last.player?.reason ?? ""}`)) return null;
  return { reason: last.player?.reason ?? last.player?.type ?? null, date: last.fixture!.date!.slice(0, 10) };
}

export async function fetchStatus(profile: AfProfile): Promise<AfStatus> {
  const injuryP = latestInjury(profile.id).catch(() => null);
  const [teamsResp, transfersResp, squadsResp] = await Promise.all([
    call<unknown[]>("players/teams", { player: profile.id }),
    call<Array<{ transfers: Array<{ date: string; type: string | null; teams: { in: { name: string } | null; out: { name: string } | null } }> }>>("transfers", { player: profile.id }),
    process.env.AF_SQUADS === "0" ? Promise.resolve([]) : call<Array<{ team?: { name?: string } }>>("players/squads", { player: profile.id }).catch(() => []),
  ]);
  // players/teams returns [{ team, seasons: [..] }] in v3; tolerate the {season, team} variant too.
  const teams: Array<{ season: number; team: { name: string } }> = [];
  for (const row of teamsResp as unknown as Array<Record<string, unknown>>) {
    if (Array.isArray(row.teams)) {
      for (const t of row.teams as Array<{ season: number; team: { name: string } }>) if (t?.team && typeof t.season === "number") teams.push(t);
      continue;
    }
    const team = row.team as { name: string } | undefined;
    if (team && Array.isArray(row.seasons)) for (const s of row.seasons as number[]) teams.push({ season: s, team });
    else if (team && typeof row.season === "number") teams.push({ season: row.season, team });
  }
  const transfers = transfersResp.flatMap((r) => r.transfers ?? []);
  const st = deriveStatus(teams, transfers, profile, squadsResp.map((s) => s.team?.name ?? "").filter(Boolean));
  const injury = st.freeAgentSince ? null : await injuryP;
  return { ...st, injury, injured: injury ? true : st.injured };
}

/** Current club of a coach (open career spell), matched on exact birth date. */
/** Portrait from API-Football, only on an exact birth-date match (players, then coaches). */
export async function afPhoto(name: string, birthDate: string, coach: boolean): Promise<string | null> {
  const term = searchTerm(name);
  if (!term) return null;
  if (!coach) {
    const c = (await searchProfiles(name)).find((p) => p.birth?.date === birthDate && p.score >= 0.6 && p.photo);
    if (c?.photo) return c.photo;
  }
  type Coach = { name: string; firstname?: string | null; lastname?: string | null; photo?: string | null; birth?: { date: string | null } };
  const rows = await call<Coach[]>("coachs", { search: term });
  const m = rows.find((x) => x.birth?.date === birthDate && x.photo && nameSimilarity(name, x.name ?? `${x.firstname ?? ""} ${x.lastname ?? ""}`) >= 0.6);
  return m?.photo ?? null;
}

export async function coachCurrent(name: string, birthDate: string): Promise<{ team: string; since: string | null } | null> {
  const term = searchTerm(name);
  if (!term) return null;
  type Coach = { name: string; firstname?: string | null; lastname?: string | null; birth?: { date: string | null }; career?: Array<{ team: { name: string }; start: string | null; end: string | null }> };
  const rows = await call<Coach[]>("coachs", { search: term });
  const c = rows.find((x) => x.birth?.date === birthDate && nameSimilarity(name, x.name ?? `${x.firstname ?? ""} ${x.lastname ?? ""}`) >= 0.6);
  const open = c?.career?.filter((s) => s.team?.name && !s.end).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
  return open ? { team: open.team.name, since: open.start ? open.start.slice(0, 4) : null } : null;
}
