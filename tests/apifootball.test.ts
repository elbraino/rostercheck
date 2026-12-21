import { describe, expect, it } from "vitest";
import { deriveStatus } from "../lib/apifootball";

const T = (date: string, from: string, to: string, type: string) => ({ date, type, teams: { out: { name: from }, in: { name: to } } });

describe("deriveStatus", () => {
  it("reads a release (destination = the player himself) as free agent", () => {
    const st = deriveStatus([{ season: 2025, team: { name: "AS Roma" } }], [T("2026-06-29", "AS Roma", "Dybala Paulo", "Free agent")], { nationality: "Argentina", injured: null, birth: { date: null, country: null }, name: "P. Dybala", firstname: "Paulo Bruno", lastname: "Dybala" });
    expect(st.currentClub).toBeNull();
    expect(st.freeAgentSince).toBe("2026-06-29");
  });
  it("keeps a signing as a free agent at a real club", () => {
    const st = deriveStatus([{ season: 2025, team: { name: "FC Sochi" } }], [T("2026-08-01", "FC Sochi", "Wydad AC", "Free agent")], { nationality: "Morocco", injured: null, birth: { date: null, country: null }, name: "Y. Attiyat Allah", firstname: "Yahia", lastname: "Attiyat Allah" });
    expect(st.currentClub).toBe("Wydad AC");
    expect(st.freeAgentSince).toBeNull();
  });
  it("prefers the new club when release and signing share a date", () => {
    const teams = [{ season: 2024, team: { name: "Rodez" } }, { season: 2025, team: { name: "Chad" } }];
    const st = deriveStatus(teams, [T("2023-07-01", "Dijon", "Rodez", "Free"), T("2025-06-29", "Rodez", "Ngouyamsa Nounchil Ahmad Toure", "Free agent"), T("2025-06-29", "Rodez", "Creteil", "-")],
      { nationality: "Cameroon", injured: null, birth: { date: "2000-12-21", country: null }, name: "A. Ngouyamsa", firstname: "Ngouyamsa Nounchil Ahmad", lastname: "Toure" });
    expect(st.currentClub).toBe("Creteil");
    expect(st.freeAgentSince).toBeNull();
  });
  it("trusts the current squad over a June 'release' record", () => {
    const st = deriveStatus([{ season: 2025, team: { name: "AS Roma" } }], [T("2026-06-29", "AS Roma", "Dybala Paulo", "Free agent")],
      { nationality: "Argentina", injured: null, birth: { date: null, country: null }, name: "P. Dybala", firstname: "Paulo Bruno", lastname: "Dybala" }, ["Argentina", "AS Roma"]);
    expect(st.currentClub).toBe("AS Roma");
    expect(st.freeAgentSince).toBeNull();
    expect(st.inSquad).toBe(true);
  });
  it("uses the squad club when transfers are missing, ignoring national and youth sides", () => {
    const st = deriveStatus([{ season: 2025, team: { name: "Fenerbahçe" } }], [T("2023-08-01", "Fiorentina", "Fenerbahçe", "Loan")],
      { nationality: "Morocco", injured: null, birth: { date: null, country: null }, name: "S. Amrabat" }, ["Morocco", "Morocco U23", "Ajax"]);
    expect(st.currentClub).toBe("Ajax");
  });
  it("falls back to history when no squad lists the player", () => {
    const st = deriveStatus([{ season: 2025, team: { name: "AS Roma" } }], [T("2026-06-29", "AS Roma", "Dybala Paulo", "Free agent")],
      { nationality: "Argentina", injured: null, birth: { date: null, country: null }, name: "P. Dybala", firstname: "Paulo Bruno", lastname: "Dybala" }, []);
    expect(st.freeAgentSince).toBe("2026-06-29");
  });
});
