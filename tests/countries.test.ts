import { describe, expect, it } from "vitest";
import { countryFromNationality, countryFromPhones } from "@/lib/countries";

describe("countryFromNationality", () => {
  it("reads Wikidata and API-Football spellings", () => {
    expect(countryFromNationality("France")).toMatchObject({ code: "FR", flag: "🇫🇷", name: "France" });
    expect(countryFromNationality("Kingdom of the Netherlands")?.code).toBe("NL");
    expect(countryFromNationality("Côte d'Ivoire")?.code).toBe("CI");
    expect(countryFromNationality("Cote D'Ivoire")?.code).toBe("CI");
    expect(countryFromNationality("Congo DR")?.code).toBe("CD");
    expect(countryFromNationality("Korea Republic")?.code).toBe("KR");
    expect(countryFromNationality("Bosnia and Herzegovina")?.code).toBe("BA");
    expect(countryFromNationality("Turkey")?.code).toBe("TR");
    expect(countryFromNationality("Morocco")?.name).toBe("Maroc");
    expect(countryFromNationality("England")?.name).toBe("Angleterre");
  });
  it("returns null for unknown or empty values", () => {
    expect(countryFromNationality("")).toBeNull();
    expect(countryFromNationality("Atlantis")).toBeNull();
  });
});

describe("countryFromPhones", () => {
  it("uses the international calling code", () => {
    expect(countryFromPhones(["+33 6 12 34 56 78"])?.code).toBe("FR");
    expect(countryFromPhones(["0612345678", "+212 6 61 00 00 00"])?.code).toBe("MA");
    expect(countryFromPhones(["0044 7700 900000"])?.code).toBe("GB");
    expect(countryFromPhones(["+1 212 555 0100"])?.code).toBe("US");
    expect(countryFromPhones(["0612345678"])).toBeNull();
  });
});

import { contactCountry } from "@/lib/countries";
import { nationalTeamOf } from "@/lib/apifootball";

describe("national team", () => {
  it("takes the latest senior side (switched nations)", () => {
    const nt = nationalTeamOf([{ season: 2025, team: { name: "Chad" } }, { season: 2020, team: { name: "Cameroon" } }, { season: 2024, team: { name: "Rodez" } }]);
    expect(nt).toMatchObject({ country: "Chad", senior: true });
  });
  it("falls back to a youth side", () => {
    expect(nationalTeamOf([{ season: 2024, team: { name: "Belgium U21" } }, { season: 2024, team: { name: "Antwerp" } }])).toMatchObject({ country: "Belgium", senior: false });
  });
  it("is null for club-only careers", () => {
    expect(nationalTeamOf([{ season: 2024, team: { name: "Rodez" } }])).toBeNull();
  });
  it("is shown before nationality", () => {
    const c = contactCountry({ nationalTeam: { country: "Morocco", senior: true }, nationality: "France" });
    expect(c?.name).toBe("Maroc");
    expect(c?.why).toBe("Sélection nationale");
    expect(contactCountry({ nationality: "France" })?.why).toBe("Nationalité");
  });
});

import { wikidataNationalTeam } from "@/lib/classify";

describe("wikidataNationalTeam", () => {
  it("prefers the senior side, using the team's country", () => {
    const sp = (team: string, country: string | null, start: string | null, end: string | null) => ({ kind: "player" as const, team, start, end, national: true, country });
    const p = { spells: [sp("France national under-21 football team", "France", "2016-01-01", "2018-01-01"), sp("Morocco national football team", "Morocco", "2019-01-01", null), { kind: "player" as const, team: "Ajax", start: "2018-01-01", end: null, national: false }] } as unknown as Parameters<typeof wikidataNationalTeam>[0];
    expect(wikidataNationalTeam(p)).toMatchObject({ country: "Morocco", senior: true, source: "wikidata" });
  });
});
