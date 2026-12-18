import { describe, expect, it } from "vitest";
import { classifyOne, type Deps } from "@/lib/classify";
import type { AfStatus } from "@/lib/apifootball";
import type { WikidataPerson } from "@/lib/wikidata";

const NOW = new Date("2026-12-14T12:00:00Z");
const P: WikidataPerson = { wikidataId: "Q9", label: "Achraf Hakimi", names: ["Achraf Hakimi"], description: null, tmPlayerId: "398073", tmManagerId: null, birthDate: "1998-11-04", deathDate: null, nationality: "Morocco", positions: [], spells: [{ kind: "player", team: "Paris Saint-Germain", start: "2021-07-06", end: null, national: false }], image: null, altProfiles: [] };
const AF = { id: 9, name: "A. Hakimi", firstname: "Achraf", lastname: "Hakimi", birth: { date: "1998-11-04", country: "Spain" }, nationality: "Morocco", photo: null, position: "Defender" };
const STATUS: AfStatus = { currentClub: "Paris Saint Germain", lastSeason: 2026, lastTransfer: null, injured: false };

function deps(calls: string[]): Deps {
  return {
    search: async () => [P.wikidataId], people: async () => [P],
    afSearch: async () => { calls.push("search"); return [{ ...AF, injured: null, score: 1 }]; },
    afStatus: async (p) => { calls.push(`status:${p.id}`); return STATUS; },
    cacheGet: async () => null, cacheSet: async () => undefined, now: () => NOW,
  };
}

describe("API-Football match reuse", () => {
  it("first run searches, stores the profile and the check time", async () => {
    const calls: string[] = [];
    const r = await classifyOne({ ref: "a", name: "Achraf Hakimi" }, deps(calls));
    expect(calls).toEqual(["search", "status:9"]);
    expect(r.afProfile?.id).toBe(9);
    expect(r.afCheckedAt).toBe(NOW.toISOString());
    expect(r.sources).toContain("api-football");
  });
  it("refresh with a stored match skips the search", async () => {
    const calls: string[] = [];
    await classifyOne({ ref: "a", name: "Achraf Hakimi", knownAf: AF }, deps(calls));
    expect(calls).toEqual(["status:9"]);
  });
  it("searches again when the stored match has another birth date", async () => {
    const calls: string[] = [];
    await classifyOne({ ref: "a", name: "Achraf Hakimi", knownAf: { ...AF, id: 7, birth: { date: "1990-01-01", country: null } } }, deps(calls));
    expect(calls).toEqual(["search", "status:9"]);
  });
});
