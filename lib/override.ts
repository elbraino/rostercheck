import type { ContactResult } from "./types";

/**
 * Current club set by the team (admin edit or an approved user report). Shown instead of the automatic club
 * until API-Football records a transfer dated after the correction: then the automatic club is newer and wins.
 */
export type ClubOverride = { club: string | null; free: boolean; by: string | null; at: string };

export function overrideActive(r: Pick<ContactResult, "lastTransfer"> | null, ov: ClubOverride | null): ov is ClubOverride {
  if (!ov) return false;
  const lt = r?.lastTransfer?.date;
  return !(lt && lt > ov.at.slice(0, 10));
}

export function applyOverride(r: ContactResult, ov: ClubOverride | null): ContactResult {
  if (!overrideActive(r, ov)) return r;
  const day = new Date(ov.at).toLocaleDateString("fr-FR");
  const sources = [...(r.sources ?? []).filter((s) => s !== "team"), "team"];
  const note = `Club corrigé par l'équipe le ${day}${ov.by ? ` (${ov.by})` : ""}.`;
  if (ov.free || !ov.club) return { ...r, profile: "player", currentClub: null, since: null, clubCountry: null, league: null, statusText: "Libre, sans club", sources, note };
  const same = r.currentClub === ov.club;
  return {
    ...r,
    profile: "player",
    currentClub: ov.club,
    clubCountry: same ? r.clubCountry ?? null : null,
    league: same ? r.league ?? null : null,
    since: same ? r.since ?? null : null,
    statusText: `Joueur – ${ov.club}`,
    sources,
    note,
  };
}

/** Builds an override from what the admin typed: empty or "libre" = free agent. */
export function parseOverride(input: string, by: string | null): ClubOverride {
  const v = input.trim().slice(0, 80);
  const free = !v || /^(libre|sans club|free( agent)?)$/i.test(v);
  return { club: free ? null : v, free, by, at: new Date().toISOString() };
}
