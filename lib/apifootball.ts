import { q } from "./db";
import { fetchJson, UpstreamError } from "./http";
import { nameSimilarity, searchTerm } from "./normalize";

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
  lastSeason: number | null;
  lastTransfer: { date: string; from: string | null; to: string | null; type: string | null } | null;
  injured: boolean | null;
};

type Envelope<T> = { response: T; errors: unknown; results: number };

export function apiFootballEnabled(): boolean {
  return Boolean(process.env.API_FOOTBALL_KEY);
}

const recent: number[] = [];
const envInt = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };

/** Plan guards: per-minute spacing (AF_RPM, default 10 = free plan) and a daily budget (AF_DAILY, default 95). */
async function budget(): Promise<void> {
  const rpm = envInt("AF_RPM", 10);
  for (;;) {
    const now = Date.now();
    while (recent.length && now - recent[0] > 60_000) recent.shift();
    if (recent.length < rpm) break;
    const wait = 60_000 - (now - recent[0]) + 50;
    if (wait > 8_000) throw new UpstreamError("API-Football: per-minute budget reached");
    await new Promise((r) => setTimeout(r, wait));
  }
  const day = new Date().toISOString().slice(0, 10);
  const [row] = await q<{ n: number }>(
    `INSERT INTO rc_cache (key, payload, fetched_at) VALUES ($1, '{"n":1}', now())
     ON CONFLICT (key) DO UPDATE SET payload = jsonb_build_object('n', (rc_cache.payload->>'n')::int + 1), fetched_at = now()
     RETURNING (payload->>'n')::int AS n`,
    [`af:${day}`],
  );
  if (row.n > envInt("AF_DAILY", 95)) throw new UpstreamError("API-Football: daily budget reached");
  recent.push(Date.now());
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
  const data = await fetchJson<Envelope<T>>(`${BASE}/${path}?${qs}`, { headers: { "x-apisports-key": key } });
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

export function deriveStatus(
  teams: Array<{ season: number; team: { name: string } }>,
  transfers: Array<{ date: string; type: string | null; teams: { in: { name: string } | null; out: { name: string } | null } }>,
  profile: Pick<AfProfile, "nationality" | "injured" | "birth">,
): AfStatus {
  const national = new Set([profile.nationality, profile.birth?.country].filter(Boolean).map((s) => s!.toLowerCase()));
  const clubSeasons = teams.filter((t) => t.team?.name && !national.has(t.team.name.toLowerCase()) && !YOUTH_OR_NATIONAL.test(t.team.name));
  const lastSeason = clubSeasons.reduce<number | null>((m, t) => (m === null || t.season > m ? t.season : m), null);
  const latestTransfer = [...transfers].filter((t) => t.date).sort((a, b) => b.date.localeCompare(a.date))[0];

  let currentClub: string | null = null;
  if (lastSeason !== null) {
    const inLast = clubSeasons.filter((t) => t.season === lastSeason).map((t) => t.team.name);
    currentClub = inLast.length === 1 ? inLast[0] : inLast.find((n) => n === latestTransfer?.teams.in?.name) ?? inLast[inLast.length - 1];
  }
  if (latestTransfer?.teams.in?.name) {
    const transferSeason = currentSeason(new Date(latestTransfer.date + "T00:00:00Z"));
    if (lastSeason === null || transferSeason >= lastSeason) currentClub = latestTransfer.teams.in.name;
  }
  return {
    currentClub,
    lastSeason,
    lastTransfer: latestTransfer
      ? { date: latestTransfer.date, from: latestTransfer.teams.out?.name ?? null, to: latestTransfer.teams.in?.name ?? null, type: latestTransfer.type ?? null }
      : null,
    injured: profile.injured ?? null,
  };
}

export async function fetchStatus(profile: AfProfile): Promise<AfStatus> {
  const [teamsResp, transfersResp] = await Promise.all([
    call<unknown[]>("players/teams", { player: profile.id }),
    call<Array<{ transfers: Array<{ date: string; type: string | null; teams: { in: { name: string } | null; out: { name: string } | null } }> }>>("transfers", { player: profile.id }),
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
  return deriveStatus(teams, transfers, profile);
}

/** Current club of a coach (open career spell), matched on exact birth date. */
export async function coachCurrent(name: string, birthDate: string): Promise<{ team: string; since: string | null } | null> {
  const term = searchTerm(name);
  if (!term) return null;
  type Coach = { name: string; firstname?: string | null; lastname?: string | null; birth?: { date: string | null }; career?: Array<{ team: { name: string }; start: string | null; end: string | null }> };
  const rows = await call<Coach[]>("coachs", { search: term });
  const c = rows.find((x) => x.birth?.date === birthDate && nameSimilarity(name, x.name ?? `${x.firstname ?? ""} ${x.lastname ?? ""}`) >= 0.6);
  const open = c?.career?.filter((s) => s.team?.name && !s.end).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
  return open ? { team: open.team.name, since: open.start ? open.start.slice(0, 4) : null } : null;
}
