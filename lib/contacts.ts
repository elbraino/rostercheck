import { dbCache } from "./cache";
import { classifyMany, defaultDeps, noCache } from "./classify";
import { applyClubCheck } from "./clubcheck";
import { applyOverride } from "./override";
import { q } from "./db";

/** Human confirmation of the match: who said it is (or is not) the right person, and when. */
export type Verified = { ok: boolean; by: string | null; byId: string | null; qid: string | null; at: string };
import type { ContactInput, ContactResult, ContactRole } from "./types";

export type ContactRow = {
  id: string;
  agent_id: string | null;
  name: string;
  birth_year: number | null;
  club: string | null;
  nationality: string | null;
  label: string | null;
  role: ContactRole | null;
  phones: string[];
  emails: string[];
  private: boolean;
  enrichment: import("./types").Enrichment | null;
  representation: import("./types").Representation | null;
  club_check: import("./clubcheck").ClubCheck | null;
  club_override?: import("./override").ClubOverride | null;
  news: import("./news").NewsItem[] | null;
  org_ai: import("./orgextract").OrgAi | null;
  excluded_qids: string[] | null;
  verified: Verified | null;
  pin_wikidata: string | null;
  pin_af: number | null;
  result: ContactResult | null;
  classified_at: Date | null;
  last_error: string | null;
  unlocked: boolean;
  created_at: Date;
};

export function toInput(r: ContactRow): ContactInput {
  return { ref: r.id, name: r.name, birthYear: r.birth_year, club: r.club, nationality: r.nationality, label: r.label, role: r.role, pinWikidataId: r.pin_wikidata, pinApiFootballId: r.pin_af, excludeQids: r.excluded_qids ?? [], phones: r.phones, knownAf: r.result?.afProfile ?? null };
}

/** Classify (or refresh) the given contacts and persist results. */
export async function classifyAndStore(rows: ContactRow[], force: boolean): Promise<{ done: number; failed: number }> {
  if (!rows.length) return { done: 0, failed: 0 };
  const deps = defaultDeps(dbCache);
  const { results, failed } = await classifyMany(rows.map(toInput), force ? noCache(deps) : deps);
  const checks = new Map(rows.map((r) => [r.id, r.club_check]));
  const overrides = new Map(rows.map((r) => [r.id, r.club_override ?? null]));
  for (const r of results) {
    const { ref, ...rest } = r;
    // Team correction last: it wins until API-Football records a newer transfer.
    const merged = applyOverride(applyClubCheck({ ...rest, ref } as import("./types").ContactResult, checks.get(ref ?? "") ?? null), overrides.get(ref ?? "") ?? null);
    await q("UPDATE rc_contacts SET result = $2, classified_at = now(), last_error = NULL WHERE id = $1", [ref, JSON.stringify(merged)]);
  }
  if (failed.length) await q("UPDATE rc_contacts SET last_error = 'Source indisponible, réessayer' WHERE id = ANY($1::uuid[])", [failed]);
  return { done: results.length, failed: failed.length };
}

export const BATCH = 15;
