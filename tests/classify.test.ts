import { describe, expect, it } from "vitest";
import { classifyOne, statusOf, type Deps } from "@/lib/classify";
import { cleanName, detectRole } from "@/lib/roles";
import { searchQuery, type WikidataPerson, type Spell } from "@/lib/wikidata";

const NOW = new Date("2026-12-14T12:00:00Z");
const sp = (kind: Spell["kind"], team: string, start: string | null, end: string | null = null, national = false): Spell => ({ kind, team, start, end, national });

function person(q: string, label: string, o: Partial<WikidataPerson> = {}): WikidataPerson {
  return { wikidataId: q, label, names: [label], description: null, tmPlayerId: q.slice(1), tmManagerId: null, birthDate: "1990-01-01", deathDate: null, nationality: "Spain", positions: [], spells: [], image: null, altProfiles: [], ...o };
}

function deps(list: WikidataPerson[]): Deps {
  const store = new Map<string, unknown>();
  return {
    search: async () => list.map((p) => p.wikidataId),
    people: async (q) => list.filter((p) => q.includes(p.wikidataId)),
    afSearch: null,
    afStatus: null,
    cacheGet: async (k) => (store.get(k) as never) ?? null,
    cacheSet: async (k, v) => void store.set(k, v),
    now: () => NOW,
  };
}

describe("roles", () => {
  it("detects roles from phone labels", () => {
    expect(detectRole("Carlos Carneiro Sportdirector Pacos Ferreira")).toBe("director");
    expect(detectRole("Carlos Sureda agent spain - LIAN sports")).toBe("agent");
    expect(detectRole("Cesar Peixoto head coach Farense")).toBe("coach");
    expect(detectRole("Chesron Oostwoud Spieler DM RV LV")).toBe("player");
    expect(detectRole("Christos Apostolou Manager")).toBe("agent");
    expect(detectRole("Cesar Martinez Team Manager Houston Dynamo")).toBe("staff");
    expect(detectRole("Charlton Athletic")).toBe("unknown");
  });
  it("cleans names and keeps hints", () => {
    expect(cleanName("Carlos Carneiro Sportdirector Pacos Ferreira")).toEqual({ name: "Carlos Carneiro", hints: ["Pacos Ferreira"] });
    expect(cleanName("Chris Ramsey/ Qpr Manager").name).toBe("Chris Ramsey");
    expect(cleanName("Christian (FC Schalke 04) Heidel").name).toBe("Christian Heidel");
    expect(cleanName("cem türkmen orta saha").name).toBe("Cem Türkmen");
    expect(cleanName("Christopher Freund RB Salzburg🇦🇹").name).toBe("Christopher Freund");
  });
});

describe("statusOf", () => {
  it("open coach spell wins, national team included for coaches", () => {
    const p = person("Q1", "Coach", { spells: [sp("player", "Juventus", "2011-07-01", "2015-06-30"), sp("coach", "Italy men's national football team", "2026-07-25", null, true)] });
    expect(statusOf(p, NOW)).toMatchObject({ profile: "coach", club: "Italy men's national football team" });
  });
  it("active player ignores national team, old open spell becomes ex-player", () => {
    expect(statusOf(person("Q2", "P", { birthDate: "1998-11-04", spells: [sp("player", "Morocco", "2016-01-01", null, true), sp("player", "Paris Saint-Germain", "2021-07-06")] }), NOW)).toMatchObject({ profile: "player", club: "Paris Saint-Germain", since: "2021" });
    expect(statusOf(person("Q3", "Old", { birthDate: "1975-01-01", spells: [sp("player", "Treviso", "2005-01-01", "2010-06-30")] }), NOW).profile).toBe("ex_player");
    expect(statusOf(person("Q4", "Dead", { deathDate: "2026-01-19" }), NOW).profile).toBe("deceased");
  });
});

describe("classifyOne", () => {
  it("matches with club hint from the label and prefers the staff profile for directors", async () => {
    const p = person("Q213091", "Carlos Bocanegra", { tmManagerId: "43972", spells: [sp("player", "Atlanta United FC", null, "2014-01-01")] });
    const r = await classifyOne({ ref: "a", name: "Carlos Bocanegra", label: "Carlos Bocanegra Technischer Director Atlanta United FC" }, deps([p]));
    expect(r.category).toBe("tm_profile");
    expect(r.confidenceLabel).toMatch(/club concordant/);
    expect(r.transfermarktUrl).toBe("https://www.transfermarkt.com/-/profil/trainer/43972");
    expect(r.transfermarktUrl2).toBe("https://www.transfermarkt.com/-/profil/spieler/213091");
  });
  it("homonyms → ambiguous; club in label resolves", async () => {
    const a = person("Q71", "Mohamed Ali", { spells: [sp("player", "Raja Casablanca", "2022-01-01")] });
    const b = person("Q72", "Mohamed Ali", { birthDate: "2001-05-05", spells: [sp("player", "Wydad AC", "2023-01-01")] });
    expect((await classifyOne({ ref: "a", name: "Mohamed Ali" }, deps([a, b]))).category).toBe("ambiguous");
    const r = await classifyOne({ ref: "b", name: "Mohamed Ali", label: "Mohamed Ali / Raja scout" }, deps([a, b]));
    expect(r.wikidataId).toBe("Q71");
    const pinned = await classifyOne({ ref: "c", name: "Mohamed Ali", pinWikidataId: "Q72" }, deps([a, b]));
    expect(pinned.wikidataId).toBe("Q72");
  });
  it("director label vs active player without club evidence → to_verify", async () => {
    const p = person("Q9", "André Geraldes", { names: ["André Geraldes", "Andre Geraldes"], birthDate: "1991-05-02", spells: [sp("player", "Maccabi Tel Aviv F.C.", "2023-07-01")] });
    const r = await classifyOne({ ref: "a", name: "Andre Geraldes", label: "Andre Geraldes CEO Varzim SC" }, deps([p]));
    expect(r.category).toBe("to_verify");
  });
  it("long aliases do not swallow short names", async () => {
    const p = person("Q5", "Delfo Bellini", { names: ["Delfo Bellini", "Antonio Giovanni Battista Delfo Bellini"] });
    expect((await classifyOne({ ref: "a", name: "Antonio Di Battista" }, deps([p]))).category).toBe("not_found");
  });
  it("escapes names in the search query", () => {
    expect(searchQuery(['N"Golo'])).toContain('"N\\"Golo"');
  });
});
