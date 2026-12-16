import { describe, expect, it } from "vitest";
import { deriveStatus } from "../lib/apifootball";

describe("national teams are not clubs", () => {
  it("ignores 'Ivory Coast' and keeps the club", () => {
    const st = deriveStatus([{ season: 2025, team: { name: "AS Roma" } }, { season: 2026, team: { name: "Ivory Coast" } }], [], { nationality: "France", injured: null, birth: { date: null, country: "France" } });
    expect(st.currentClub).toBe("AS Roma");
  });
});
